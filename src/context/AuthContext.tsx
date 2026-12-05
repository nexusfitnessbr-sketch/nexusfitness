import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import type { UserProfile } from '../types/nexus';
import { ADMIN_BOOTSTRAP_EMAIL } from '../utils/nexusLogic';

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  isAdmin: boolean;
  isVerified: boolean;
  isBanned: boolean;
  signInWithGoogle: (rememberMe: boolean) => Promise<void>;
  signInWithEmail: (email: string, password: string, rememberMe: boolean) => Promise<void>;
  registerWithEmail: (name: string, email: string, password: string) => Promise<void>;
  sendPasswordReset: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshAuthUser: () => Promise<void>;
  logout: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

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
      return 'O login com Google foi cancelado antes da conclusão.';
    case 'auth/popup-blocked':
      return 'O navegador bloqueou a janela do Google. Permita popups para continuar.';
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
  const [authReady, setAuthReady] = useState(false);

  const syncUserDocuments = async (firebaseUser: User) => {
    const uid = firebaseUser.uid;
    const email = (firebaseUser.email || '').trim().toLowerCase();
    const displayName = (
      firebaseUser.displayName ||
      email.split('@')[0] ||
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
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (!firebaseUser) {
        setProfile(null);
        setIsAdmin(false);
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

  const signInWithGoogle = async (rememberMe: boolean) => {
    await setPersistence(
      auth,
      rememberMe ? browserLocalPersistence : browserSessionPersistence
    );
    await signInWithPopup(auth, googleProvider);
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

  const logout = async () => {
    await signOut(auth);
  };

  const getIdToken = async () => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  };

  const value: AuthContextValue = {
    user,
    profile,
    authReady,
    isAdmin,
    isVerified: Boolean(user?.emailVerified),
    isBanned: Boolean(profile?.banned),
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    sendPasswordReset,
    resendVerificationEmail,
    refreshAuthUser,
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
