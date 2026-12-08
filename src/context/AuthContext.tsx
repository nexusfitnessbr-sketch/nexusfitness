import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  createMeetGoogleProvider,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type { CentralAreaKey, UserProfile, VipAccessRecord } from '../types/nexus';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  evaluateVipStatus,
  normalizeCentralArea,
  resolveCentralLeadAreaFromStaff,
  resolveUserCentralLeadArea,
} from '../utils/nexusLogic';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  isAdmin: boolean;
  isVerified: boolean;
  isBanned: boolean;
  isVip: boolean;
  vipAccess: VipAccessRecord | null;
  centralLeadArea: CentralAreaKey | null;
  meetAccessToken: string | null;
  meetAccountEmail: string | null;
  connectGoogleMeetAccount: (
    expectedLeadEmail?: string
  ) => Promise<{ email: string; accessToken: string }>;
  disconnectGoogleMeetAccount: () => void;
  signInWithGoogle: (rememberMe: boolean) => Promise<void>;
  signInWithEmail: (email: string, password: string, rememberMe: boolean) => Promise<void>;
  registerWithEmail: (name: string, email: string, password: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshAuthUser: () => Promise<void>;
  updateProfileAvatar: (photoUrl: string) => Promise<void>;
  logout: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

// In-memory-only Google Meet OAuth token cache (never stored in localStorage or sessionStorage)
let inMemoryMeetToken: string | null = null;
let inMemoryMeetEmail: string | null = null;

const AuthContext = createContext<AuthContextValue | null>(null);

export function translateFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: string }).code)
      : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'E-mail ou senha inválidos.';
    case 'auth/invalid-email':
      return 'Informe um endereço de e-mail válido.';
    case 'auth/email-already-in-use':
      return 'Este e-mail já está cadastrado na comunidade. Tente entrar ou recuperar sua senha.';
    case 'auth/weak-password':
      return 'A senha deve ter pelo menos 6 caracteres.';
    case 'auth/operation-not-allowed':
      return 'Provedor E-mail/Senha ainda não ativado no Firebase Console. Utilize o login com Google ou ative E-mail/Senha em Authentication > Sign-in method.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'O login com Google foi cancelado antes da conclusão.';
    case 'auth/popup-blocked':
      return 'O navegador bloqueou a janela do Google. Permita popups para continuar.';
    case 'auth/unauthorized-domain': {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'seu-dominio.vercel.app';
      return `Domínio "${host}" ainda não autorizado no Firebase Authentication. No Firebase Console > Authentication > Settings > Authorized domains, adicione exatamente "${host}" (sem https:// e sem asterisco *).`;
    }
    case 'auth/too-many-requests':
      return 'Muitas tentativas em sequência. Aguarde alguns minutos e tente novamente.';
    case 'auth/network-request-failed':
      return 'Falha de conexão com o serviço de autenticação. Verifique sua internet.';
    default:
      return err instanceof Error ? err.message : 'Não foi possível concluir a autenticação.';
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [vipAccess, setVipAccess] = useState<VipAccessRecord | null>(null);
  const [orderVipActive, setOrderVipActive] = useState(false);
  const [staffLeadArea, setStaffLeadArea] = useState<CentralAreaKey | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [meetAccessToken, setMeetAccessToken] = useState<string | null>(
    () => inMemoryMeetToken
  );
  const [meetAccountEmail, setMeetAccountEmail] = useState<string | null>(
    () => inMemoryMeetEmail
  );

  const syncUserToSupabase = async (
    firebaseUser: User,
    overrides?: { displayName?: string; photoURL?: string | null }
  ) => {
    try {
      const token = await firebaseUser.getIdToken();
      if (!token) return;
      await fetch('/api/users/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          displayName:
            overrides?.displayName ||
            firebaseUser.displayName ||
            'Membro NEXUSFIT',
          photoURL:
            overrides?.photoURL !== undefined
              ? overrides.photoURL
              : firebaseUser.photoURL || null,
        }),
      });
    } catch {
      // Sincronização auxiliar não bloqueia o fluxo de login.
    }
  };

  const syncUserDocuments = async (firebaseUser: User) => {
    const uid = firebaseUser.uid;
    const email = (firebaseUser.email || '').trim().toLowerCase();
    // Nome público nunca deriva do e-mail: e-mail só é visível para administradores.
    const displayName = (
      firebaseUser.displayName ||
      'Membro NEXUSFIT'
    ).slice(0, 60);
    const photoURL = firebaseUser.photoURL?.trim();
    const isBootstrapAdmin =
      firebaseUser.emailVerified && email === ADMIN_BOOTSTRAP_EMAIL;

    let isExplicitAdmin = false;
    if (firebaseUser.emailVerified) {
      try {
        const adminSnap = await getDoc(doc(db, 'admins', uid));
        isExplicitAdmin = adminSnap.exists();
      } catch {
        isExplicitAdmin = false;
      }
    }

    const adminFlag = isBootstrapAdmin || isExplicitAdmin;

    // Responsável de área: fonte de verdade é centralStaff/{email}.
    // Fallback para o mapa legado de e-mails, caso o documento ainda
    // não exista (antes da seed).
    if (firebaseUser.emailVerified) {
      try {
        const staffSnap = await getDoc(doc(db, 'centralStaff', email));
        const staffArea = resolveCentralLeadAreaFromStaff(
          staffSnap.exists() ? (staffSnap.data() as { area?: unknown; active?: unknown }) : null
        );
        setStaffLeadArea(staffArea);
        if (staffSnap.exists() && staffSnap.data()?.uid !== uid) {
          try {
            await updateDoc(doc(db, 'centralStaff', email), {
              uid,
              updatedAt: serverTimestamp(),
            });
          } catch {
            // Registro do uid é opcional; não bloqueia o login.
          }
        }
      } catch {
        setStaffLeadArea(null);
      }
    } else {
      setStaffLeadArea(null);
    }

    const userDocRef = doc(db, 'users', uid);
    const publicDocRef = doc(db, 'publicProfiles', uid);

    let existingUserSnap;
    try {
      existingUserSnap = await getDoc(userDocRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `users/${uid}`);
    }

    if (!existingUserSnap.exists()) {
      const batch = writeBatch(db);
      const roleValue = adminFlag ? 'admin' : 'member';
      const privatePayload: Record<string, unknown> = {
        uid,
        email: email || `${uid}@nexusfit.user`,
        displayName,
        role: roleValue,
        banned: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const publicPayload: Record<string, unknown> = {
        uid,
        displayName,
        role: roleValue,
        banned: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (photoURL) {
        privatePayload.photoURL = photoURL.slice(0, 500);
        publicPayload.photoURL = photoURL.slice(0, 500);
      }
      batch.set(userDocRef, privatePayload);
      batch.set(publicDocRef, publicPayload);
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
      }

      setProfile({
        uid,
        email: String(privatePayload.email),
        displayName,
        photoURL: photoURL || undefined,
        role: roleValue,
        banned: false,
      });
      setIsAdmin(adminFlag);
      void syncUserToSupabase(firebaseUser, { displayName, photoURL: photoURL || null });
      return;
    }

    const data = existingUserSnap.data() as UserProfile;
    const effectiveAdmin = adminFlag || (firebaseUser.emailVerified && data.role === 'admin');
    setProfile({
      uid: data.uid,
      email: data.email,
      displayName: data.displayName,
      photoURL: data.photoURL,
      role: effectiveAdmin ? 'admin' : data.role,
      banned: Boolean(data.banned),
    });
    setIsAdmin(effectiveAdmin);
    void syncUserToSupabase(firebaseUser, {
      displayName: data.displayName || displayName,
      photoURL: data.photoURL || photoURL || null,
    });
  };

  useEffect(() => {
    void getRedirectResult(auth).catch(() => {
      // Handled by onAuthStateChanged when redirect succeeds
    });
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (!firebaseUser) {
        inMemoryMeetToken = null;
        inMemoryMeetEmail = null;
        setMeetAccessToken(null);
        setMeetAccountEmail(null);
        setProfile(null);
        setIsAdmin(false);
        setVipAccess(null);
        setOrderVipActive(false);
        setStaffLeadArea(null);
        setAuthReady(true);
        return;
      }
      try {
        await syncUserDocuments(firebaseUser);
      } catch (err) {
        console.error('Erro ao sincronizar perfil do usuário:', err);
      } finally {
        setAuthReady(true);
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const uid = user?.uid;
    if (!uid) {
      setVipAccess(null);
      return;
    }

    const vipRef = doc(db, 'vipAccess', uid);
    const unsubscribe = onSnapshot(
      vipRef,
      (snap) => {
        if (!snap.exists()) {
          setVipAccess(null);
          return;
        }
        const data = snap.data() as Record<string, unknown>;
        const areasRaw = Array.isArray(data.areas) ? data.areas : [];
        const areas = areasRaw
          .map((a) => normalizeCentralArea(a))
          .filter((a): a is CentralAreaKey => a !== null);

        setVipAccess({
          uid: String(data.uid || uid),
          active: Boolean(data.active),
          allAreas: Boolean(data.allAreas),
          areas,
          grantedBy: String(data.grantedBy || ''),
          note: data.note ? String(data.note) : undefined,
          expiresAt:
            typeof data.expiresAt === 'string' && data.expiresAt.trim()
              ? data.expiresAt.trim()
              : null,
          grantedAtMs:
            data.createdAt &&
            typeof data.createdAt === 'object' &&
            'toMillis' in data.createdAt
              ? (data.createdAt as { toMillis: () => number }).toMillis()
              : undefined,
          updatedAtMs:
            data.updatedAt &&
            typeof data.updatedAt === 'object' &&
            'toMillis' in data.updatedAt
              ? (data.updatedAt as { toMillis: () => number }).toMillis()
              : undefined,
        });
      },
      () => {
        setVipAccess(null);
      }
    );

    return unsubscribe;
  }, [user?.uid]);

  useEffect(() => {
    let cancelled = false;
    const uid = user?.uid;
    const verified = Boolean(user?.emailVerified);
    if (!uid || !verified || !auth.currentUser) {
      setOrderVipActive(false);
      return;
    }

    const checkOrderVip = async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token || cancelled) return;
        const resp = await fetch('/api/orders/mine', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!resp.ok || cancelled) return;
        const data = (await resp.json()) as { isVip?: unknown };
        if (!cancelled) {
          setOrderVipActive(Boolean(data.isVip));
        }
      } catch {
        // Silencioso se o backend estiver temporariamente inacessível
      }
    };

    void checkOrderVip();
    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        void checkOrderVip();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [user?.uid, user?.emailVerified]);

  const connectGoogleMeetAccount = async (
    expectedLeadEmail?: string
  ): Promise<{ email: string; accessToken: string }> => {
    const currentUser = auth.currentUser;
    const hintEmail =
      isAdmin && currentUser?.email ? currentUser.email : expectedLeadEmail;
    const provider = createMeetGoogleProvider(hintEmail);

    let result;
    try {
      if (
        currentUser &&
        currentUser.providerData.some((p) => p.providerId === 'google.com')
      ) {
        result = await reauthenticateWithPopup(currentUser, provider);
      } else {
        result = await signInWithPopup(auth, provider);
      }
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        throw new Error('Conexão com o Google Meet cancelada antes da confirmação.');
      }
      if (code === 'auth/popup-blocked') {
        throw new Error(
          'O navegador bloqueou a janela do Google. Permita pop-ups para este site e tente novamente.'
        );
      }
      if (code === 'auth/user-mismatch') {
        throw new Error(
          `Selecione a mesma conta Google da sua sessão atual (${
            currentUser?.email || expectedLeadEmail || ''
          }) para autorizar o Google Meet.`
        );
      }
      throw err;
    }

    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken;
    if (!accessToken) {
      throw new Error(
        'Não foi possível obter a permissão de acesso ao Google Meet. Tente novamente.'
      );
    }

    const connectedEmail = (result.user.email || '').trim().toLowerCase();
    if (
      expectedLeadEmail &&
      !isAdmin &&
      connectedEmail !== expectedLeadEmail.trim().toLowerCase()
    ) {
      throw new Error(
        `Esta área aceita apenas a conta Google responsável (${expectedLeadEmail}) ou o administrador principal.`
      );
    }

    inMemoryMeetToken = accessToken;
    inMemoryMeetEmail = connectedEmail;
    setMeetAccessToken(accessToken);
    setMeetAccountEmail(connectedEmail);
    return { email: connectedEmail, accessToken };
  };

  const disconnectGoogleMeetAccount = () => {
    inMemoryMeetToken = null;
    inMemoryMeetEmail = null;
    setMeetAccessToken(null);
    setMeetAccountEmail(null);
  };

  const signInWithGoogle = async (rememberMe: boolean) => {
    // No celular a janela popup do Google costuma ser fechada/bloqueada
    // pelo navegador ("login cancelado antes da conclusão"): usa redirect,
    // que volta para o site já autenticado. O authDomain é o próprio site
    // (proxy /__/auth no vercel.json), então o redirect funciona mesmo com
    // o bloqueio de armazenamento de terceiros do Chrome.
    const isMobile =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(pointer: coarse)').matches ||
        /Android|iPhone|iPad|iPod/i.test(navigator.userAgent));
    if (isMobile) {
      await setPersistence(
        auth,
        rememberMe ? browserLocalPersistence : browserSessionPersistence
      );
      await signInWithRedirect(auth, googleProvider);
      return;
    }
    // Desktop: abre o popup imediatamente no clique, sem await antes —
    // esperar qualquer coisa antes faz o navegador tratar como popup
    // não solicitado e fechar/bloquear a janela do Google.
    // A persistência local já é o padrão; só ajusta antes quando o
    // usuário desmarca "Permanecer conectado".
    if (!rememberMe) {
      await setPersistence(auth, browserSessionPersistence);
    }
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: string }).code)
          : '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      throw err;
    }
  };

  const signInWithEmail = async (
    email: string,
    password: string,
    rememberMe: boolean
  ) => {
    await setPersistence(
      auth,
      rememberMe ? browserLocalPersistence : browserSessionPersistence
    );
    await signInWithEmailAndPassword(auth, email.trim(), password);
  };

  const registerWithEmail = async (name: string, email: string, password: string) => {
    await setPersistence(auth, browserLocalPersistence);
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    await updateProfile(cred.user, { displayName: name.trim().slice(0, 60) });
    await sendEmailVerification(cred.user);
    await syncUserDocuments(cred.user);
  };

  const sendPasswordReset = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  const resendVerificationEmail = async () => {
    if (auth.currentUser) {
      await sendEmailVerification(auth.currentUser);
    }
  };

  const refreshAuthUser = async () => {
    if (auth.currentUser) {
      await auth.currentUser.reload();
      setUser({ ...auth.currentUser } as User);
      await syncUserDocuments(auth.currentUser);
    }
  };

  // Atualiza SOMENTE a foto de perfil (os demais dados permanecem protegidos)
  const updateProfileAvatar = async (photoUrl: string) => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new Error('Faça login para atualizar sua foto de perfil.');
    }
    const cleanPhotoUrl = photoUrl.trim().slice(0, 500);
    if (!cleanPhotoUrl) {
      throw new Error('URL da foto de perfil inválida.');
    }

    await updateProfile(currentUser, { photoURL: cleanPhotoUrl });

    const uid = currentUser.uid;
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      photoURL: cleanPhotoUrl,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'publicProfiles', uid), {
      photoURL: cleanPhotoUrl,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    if (currentUser.emailVerified) {
      try {
        const memRef = doc(db, 'centralMemberships', uid);
        const memSnap = await getDoc(memRef);
        if (memSnap.exists()) {
          await updateDoc(memRef, {
            photoURL: cleanPhotoUrl,
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // Atualização de foto em centralMemberships é secundária
      }
    }

    setUser({ ...currentUser } as User);
    setProfile((prev) =>
      prev
        ? { ...prev, photoURL: cleanPhotoUrl }
        : {
            uid,
            email: (currentUser.email || '').trim().toLowerCase(),
            displayName: (currentUser.displayName || 'Membro NEXUSFIT').slice(0, 60),
            photoURL: cleanPhotoUrl,
            role: isAdmin ? 'admin' : 'member',
            banned: false,
          }
    );
    void syncUserToSupabase(currentUser, {
      displayName: profile?.displayName || currentUser.displayName || undefined,
      photoURL: cleanPhotoUrl,
    });
  };

  const logout = async () => {
    inMemoryMeetToken = null;
    inMemoryMeetEmail = null;
    setMeetAccessToken(null);
    setMeetAccountEmail(null);
    setVipAccess(null);
    setOrderVipActive(false);
    await signOut(auth);
  };

  const getIdToken = async () => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  };

  // centralStaff (documento) tem prioridade; o mapa legado de e-mails
  // só vale quando o documento ainda não existe.
  const centralLeadArea =
    staffLeadArea ??
    resolveUserCentralLeadArea(user?.email, Boolean(user?.emailVerified));

  const vipEvaluation = evaluateVipStatus(vipAccess);

  const value: AuthContextValue = {
    user,
    profile,
    authReady,
    isAdmin,
    isVerified: Boolean(user?.emailVerified),
    isBanned: Boolean(profile?.banned),
    isVip: vipEvaluation.isVip || orderVipActive,
    vipAccess,
    centralLeadArea,
    meetAccessToken,
    meetAccountEmail,
    connectGoogleMeetAccount,
    disconnectGoogleMeetAccount,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    sendPasswordReset,
    resendVerificationEmail,
    refreshAuthUser,
    updateProfileAvatar,
    logout,
    getIdToken,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth deve ser utilizado dentro de AuthProvider');
  }
  return ctx;
}
