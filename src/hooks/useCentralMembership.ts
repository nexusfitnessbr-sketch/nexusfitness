import { useCallback, useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { CentralAreaKey, CentralMembershipItem } from '../types/nexus';
import { evaluateVipStatus } from '../utils/nexusLogic';

function toMs(val: unknown): number {
  if (val && typeof val === 'object' && 'toMillis' in val) {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

function mapDocToMembership(id: string, data: Record<string, unknown>): CentralMembershipItem {
  return {
    uid: String(data.uid || id),
    email: String(data.email || ''),
    displayName: String(data.displayName || 'Aluno NEXUSFIT'),
    photoURL: data.photoURL ? String(data.photoURL) : undefined,
    goal: data.goal ? String(data.goal) : undefined,
    treinamentoEnabled: Boolean(data.treinamentoEnabled),
    nutricaoEnabled: Boolean(data.nutricaoEnabled),
    marketingEnabled: Boolean(data.marketingEnabled),
    active: data.active !== false,
    updatedBy: data.updatedBy ? String(data.updatedBy) : undefined,
    createdAtMs: toMs(data.createdAt),
    updatedAtMs: toMs(data.updatedAt),
  };
}

export function useCentralMembership() {
  const { user, profile, authReady, isAdmin, isVerified, centralLeadArea, vipAccess, getIdToken } =
    useAuth();
  const [myMembership, setMyMembership] = useState<CentralMembershipItem | null>(null);
  const [students, setStudents] = useState<CentralMembershipItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [enrolling, setEnrolling] = useState(false);
  const [paidAreas, setPaidAreas] = useState<CentralAreaKey[]>([]);

  const isStaff = Boolean(isVerified && (isAdmin || centralLeadArea !== null));

  const reloadMembership = useCallback(async () => {
    if (!authReady) return;
    if (!user || !isVerified) {
      setMyMembership(null);
      setStudents([]);
      setPaidAreas([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    let base: CentralMembershipItem | null = null;
    try {
      const mySnap = await getDoc(doc(db, 'centralMemberships', user.uid));
      if (mySnap.exists()) {
        base = mapDocToMembership(mySnap.id, mySnap.data() as Record<string, unknown>);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `centralMemberships/${user.uid}`);
    }

    // Pedidos pagos no site (Supabase) liberam a área mesmo sem o
    // responsável ter marcado o acesso no Firestore ainda. O preço e a
    // área vêm do pedido; nunca confiamos no que o navegador afirma.
    let paid: CentralAreaKey[] = [];
    let paidVipFromServer = false;
    try {
      const token = await getIdToken();
      if (token) {
        const resp = await fetch('/api/orders/mine', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (resp.ok) {
          const data = (await resp.json()) as { paidAreas?: unknown; isVip?: unknown };
          paidVipFromServer = Boolean(data.isVip);
          const list = Array.isArray(data.paidAreas) ? data.paidAreas : [];
          paid = list.filter(
            (a): a is CentralAreaKey =>
              a === 'treinamento' || a === 'nutricao' || a === 'marketing'
          );
          if (paidVipFromServer) {
            paid = ['treinamento', 'nutricao', 'marketing'];
          }
        }
      }
    } catch {
      // Sem acesso ao servidor de pedidos, vale só o Firestore.
    }
    setPaidAreas(paid);

    const vipEval = evaluateVipStatus(vipAccess);
    const vipAreas: CentralAreaKey[] = vipEval.isVip
      ? vipEval.coveredAreas
      : paidVipFromServer
        ? ['treinamento', 'nutricao', 'marketing']
        : [];

    if (base) {
      setMyMembership({
        ...base,
        treinamentoEnabled:
          base.treinamentoEnabled ||
          paid.includes('treinamento') ||
          vipAreas.includes('treinamento'),
        nutricaoEnabled:
          base.nutricaoEnabled ||
          paid.includes('nutricao') ||
          vipAreas.includes('nutricao'),
        marketingEnabled:
          base.marketingEnabled ||
          paid.includes('marketing') ||
          vipAreas.includes('marketing'),
      });
    } else if (paid.length > 0 || vipAreas.length > 0) {
      setMyMembership({
        uid: user.uid,
        email: (user.email || '').trim().toLowerCase(),
        displayName: (profile?.displayName || user.displayName || 'Aluno NEXUSFIT').slice(0, 60),
        photoURL: profile?.photoURL || user.photoURL || undefined,
        treinamentoEnabled: paid.includes('treinamento') || vipAreas.includes('treinamento'),
        nutricaoEnabled: paid.includes('nutricao') || vipAreas.includes('nutricao'),
        marketingEnabled: paid.includes('marketing') || vipAreas.includes('marketing'),
        active: true,
        createdAtMs: Date.now(),
        updatedAtMs: Date.now(),
      });
    } else {
      setMyMembership(null);
    }

    if (isStaff) {
      try {
        const listSnap = await getDocs(
          query(collection(db, 'centralMemberships'), limit(100))
        );
        const roster: CentralMembershipItem[] = [];
        listSnap.forEach((d) => {
          roster.push(mapDocToMembership(d.id, d.data() as Record<string, unknown>));
        });
        roster.sort((a, b) => a.displayName.localeCompare(b.displayName, 'pt-BR'));
        setStudents(roster);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'centralMemberships');
      }
    } else {
      setStudents([]);
    }

    setLoading(false);
  }, [authReady, getIdToken, isStaff, isVerified, profile?.displayName, profile?.photoURL, user]);

  useEffect(() => {
    void reloadMembership();
  }, [reloadMembership]);

  const registerMyMembership = async (goal?: string) => {
    if (!user || !isVerified) return;
    setEnrolling(true);
    try {
      const ref = doc(db, 'centralMemberships', user.uid);
      const displayName = (
        profile?.displayName ||
        user.displayName ||
        user.email?.split('@')[0] ||
        'Aluno NEXUSFIT'
      )
        .trim()
        .slice(0, 60);
      const cleanEmail = (user.email || '').trim().toLowerCase();
      const photoURL = (profile?.photoURL || user.photoURL || '').trim();
      const cleanGoal = (goal || '').trim().slice(0, 240);

      if (!myMembership) {
        const payload: Record<string, unknown> = {
          uid: user.uid,
          email: cleanEmail,
          displayName,
          treinamentoEnabled: isAdmin,
          nutricaoEnabled: isAdmin,
          marketingEnabled: isAdmin,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (photoURL) payload.photoURL = photoURL.slice(0, 500);
        if (cleanGoal) payload.goal = cleanGoal;
        await setDoc(ref, payload);
      } else {
        const updatePayload: Record<string, unknown> = {
          displayName,
          updatedAt: serverTimestamp(),
        };
        if (photoURL) updatePayload.photoURL = photoURL.slice(0, 500);
        if (cleanGoal) updatePayload.goal = cleanGoal;
        await updateDoc(ref, updatePayload);
      }
      await reloadMembership();
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.WRITE,
        `centralMemberships/${user.uid}`
      );
    } finally {
      setEnrolling(false);
    }
  };

  const toggleStudentAreaAccess = async (
    targetUid: string,
    area: CentralAreaKey,
    enabled: boolean
  ) => {
    if (!user || !isVerified) return;
    if (!isAdmin && centralLeadArea !== area) return;

    const field =
      area === 'treinamento'
        ? 'treinamentoEnabled'
        : area === 'nutricao'
          ? 'nutricaoEnabled'
          : 'marketingEnabled';

    try {
      await updateDoc(doc(db, 'centralMemberships', targetUid), {
        [field]: enabled,
        updatedBy: (user.email || user.uid).slice(0, 254),
        updatedAt: serverTimestamp(),
      });
      await reloadMembership();
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        `centralMemberships/${targetUid}`
      );
    }
  };

  return {
    myMembership,
    students,
    loading,
    enrolling,
    isStaff,
    paidAreas,
    reloadMembership,
    registerMyMembership,
    toggleStudentAreaAccess,
  };
}
