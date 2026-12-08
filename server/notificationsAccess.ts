import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  CENTRAL_AREA_LABELS,
  CENTRAL_AREA_ROUTES,
  classifyOrderOrSubscription,
  deduplicateRecipientUids,
  evaluateManualAccess,
  filterUsersByQuery,
  isNotificationVisibleToUser,
  MANUAL_GRANT_LABELS,
  pickBestPersonDisplayName,
  resolveCategoryMemberOrigins,
  resolveEffectiveVipStatus,
  type ClassifiedPaymentRecord,
  type ManualGrantReasonKey,
} from '../src/utils/nexusLogic.ts';
import type {
  CategoryAccessLogItem,
  CategoryMemberSummaryItem,
  CentralAreaKey,
  ManualCategoryAccessItem,
  NexusRoute,
  PlatformNotificationItem,
  VipAccessRecord,
} from '../src/types/nexus.ts';
import { getSupabaseApiConfig } from './storage.ts';

type AreaKey = CentralAreaKey;
const AREAS: AreaKey[] = ['treinamento', 'nutricao', 'marketing'];

const ALLOWED_NOTIFICATION_ROUTES = new Set<NexusRoute>([
  '/',
  '/comunidade',
  '/central-fitness',
  '/central-fitness/treinamento',
  '/central-fitness/nutricao',
  '/central-fitness/marketing',
  '/nexus-news',
  '/videos',
  '/perfil',
]);

interface AuthedLike {
  uid: string;
  email: string;
  name?: string;
  token: string;
}

type AuthedRequest = Request & {
  signedInUser?: AuthedLike & { emailVerified: boolean };
  verifiedUser?: AuthedLike & { isAdmin: boolean; leadArea: AreaKey | null };
  adminUser?: AuthedLike;
};

type Middleware = (req: AuthedRequest, res: Response, next: NextFunction) => void | Promise<void>;

function isArea(value: unknown): value is AreaKey {
  return value === 'treinamento' || value === 'nutricao' || value === 'marketing';
}

function isGrantType(value: unknown): value is ManualGrantReasonKey {
  return (
    value === 'cortesia' ||
    value === 'parceria' ||
    value === 'convite' ||
    value === 'bonificacao' ||
    value === 'especial'
  );
}

async function supabaseRest(
  path: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  body?: unknown,
  extraHeaders?: Record<string, string>
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const cfg = getSupabaseApiConfig();
  if (!cfg) {
    return { ok: false, status: 503, data: { error: 'Supabase não configurado no servidor.' } };
  }
  const resp = await fetch(`${cfg.url}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: cfg.serviceRoleKey,
      Authorization: `Bearer ${cfg.serviceRoleKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...extraHeaders,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await resp.json().catch(() => null);
  return { ok: resp.ok, status: resp.status, data };
}

function parseFirestoreTimestamp(
  val: { timestampValue?: string; integerValue?: string } | undefined
): number | undefined {
  if (!val) return undefined;
  if (val.timestampValue) {
    const ms = Date.parse(val.timestampValue);
    return Number.isNaN(ms) ? undefined : ms;
  }
  if (val.integerValue) {
    const num = Number(val.integerValue);
    return Number.isFinite(num) ? num : undefined;
  }
  return undefined;
}

function mapManualAccessRow(row: Record<string, unknown>): ManualCategoryAccessItem {
  return {
    id: String(row.id || ''),
    userId: String(row.user_id || ''),
    userEmail: String(row.user_email || ''),
    userName: String(row.user_name || 'Usuário NEXUSFIT'),
    category: isArea(row.category) ? row.category : 'treinamento',
    grantType: isGrantType(row.grant_type) ? row.grant_type : 'cortesia',
    reason: String(row.reason || ''),
    grantedByUid: String(row.granted_by_uid || ''),
    grantedByEmail: String(row.granted_by_email || ''),
    grantedByName: String(row.granted_by_name || 'Responsável NEXUSFIT'),
    active: Boolean(row.active),
    grantedAt: String(row.granted_at || new Date().toISOString()),
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    revokedAt: row.revoked_at ? String(row.revoked_at) : null,
    revokedByEmail: row.revoked_by_email ? String(row.revoked_by_email) : null,
    revocationReason: row.revocation_reason ? String(row.revocation_reason) : null,
  };
}

function mapAccessLogRow(row: Record<string, unknown>): CategoryAccessLogItem {
  const actionRaw = String(row.action || 'grant');
  const action: CategoryAccessLogItem['action'] =
    actionRaw === 'update' || actionRaw === 'revoke' || actionRaw === 'expire'
      ? actionRaw
      : 'grant';
  return {
    id: String(row.id || ''),
    userId: String(row.user_id || ''),
    userEmail: String(row.user_email || ''),
    userName: String(row.user_name || 'Usuário NEXUSFIT'),
    category: isArea(row.category) ? row.category : 'treinamento',
    action,
    grantType: isGrantType(row.grant_type) ? row.grant_type : null,
    reason: row.reason ? String(row.reason) : null,
    actorUid: String(row.actor_uid || ''),
    actorEmail: String(row.actor_email || ''),
    actorName: String(row.actor_name || 'Responsável NEXUSFIT'),
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

function mapNotificationRow(
  row: Record<string, unknown>,
  readAtMap?: Map<string, string>,
  namesByUid?: Map<string, { displayName: string; email: string }>
): PlatformNotificationItem {
  const id = String(row.id || '');
  const scopeRaw = String(row.scope || 'general');
  const scope: PlatformNotificationItem['scope'] =
    scopeRaw === 'category' || scopeRaw === 'private' ? scopeRaw : 'general';
  const rawLink = row.link_route ? String(row.link_route).trim() : '';
  const linkRoute = ALLOWED_NOTIFICATION_ROUTES.has(rawLink as NexusRoute)
    ? (rawLink as NexusRoute)
    : null;
  const readAt = readAtMap?.get(id) ?? null;

  const senderUid = String(row.sender_uid || '');
  const recipientUid = row.recipient_uid ? String(row.recipient_uid) : null;
  const senderProfile = namesByUid?.get(senderUid);
  const recipientProfile = recipientUid ? namesByUid?.get(recipientUid) : undefined;

  const senderName = pickBestPersonDisplayName({
    storedName: row.sender_name ? String(row.sender_name) : '',
    profileName: senderProfile?.displayName,
    associatedEmail: row.sender_email ? String(row.sender_email) : senderProfile?.email,
    fallback: 'Equipe NEXUSFIT',
  });

  const recipientName = recipientUid
    ? pickBestPersonDisplayName({
        storedName: row.recipient_name ? String(row.recipient_name) : '',
        profileName: recipientProfile?.displayName,
        associatedEmail: row.recipient_email
          ? String(row.recipient_email)
          : recipientProfile?.email,
        fallback: 'Membro NEXUSFIT',
      })
    : null;

  return {
    id,
    scope,
    category: isArea(row.category) ? row.category : null,
    recipientUid,
    recipientEmail: null,
    recipientName,
    title: String(row.title || ''),
    message: String(row.message || ''),
    linkRoute,
    linkLabel: row.link_label ? String(row.link_label) : null,
    senderUid,
    senderEmail: '',
    senderName,
    createdAt: String(row.created_at || new Date().toISOString()),
    read: Boolean(readAt),
    readAt,
  };
}

async function fetchPlatformNamesByUids(
  uids: string[]
): Promise<Map<string, { displayName: string; email: string }>> {
  const out = new Map<string, { displayName: string; email: string }>();
  const cleanUids = Array.from(
    new Set(uids.filter((u) => /^[a-zA-Z0-9_-]{2,128}$/.test(u)))
  ).slice(0, 120);
  if (cleanUids.length === 0 || !getSupabaseApiConfig()) return out;
  const inList = cleanUids.map((u) => encodeURIComponent(u)).join(',');
  const res = await supabaseRest(
    `platform_users?select=uid,display_name,email&uid=in.(${inList})`,
    'GET'
  );
  if (res.ok && Array.isArray(res.data)) {
    for (const row of res.data as Record<string, unknown>[]) {
      const uid = String(row.uid || '').trim();
      if (!uid) continue;
      out.set(uid, {
        displayName: String(row.display_name || ''),
        email: String(row.email || ''),
      });
    }
  }
  return out;
}

export function registerNotificationAndAccessRoutes(
  router: express.Router,
  opts: {
    requireSignedInUser: Middleware;
    requireVerifiedUser: Middleware;
    firebaseProjectId?: string;
    firestoreDatabaseId?: string;
  }
): void {
  const {
    requireSignedInUser,
    requireVerifiedUser,
    firebaseProjectId,
    firestoreDatabaseId = '(default)',
  } = opts;

  async function resolveViewerEligibility(uid: string, token: string) {
    const uidEncoded = encodeURIComponent(uid);
    const nowMs = Date.now();
    const cfg = getSupabaseApiConfig();

    const classifiedPayments: ClassifiedPaymentRecord[] = [];
    const manualRows: ManualCategoryAccessItem[] = [];
    let supabaseVipRecord: VipAccessRecord | null = null;
    let firestoreVipRecord: VipAccessRecord | null = null;
    const membershipFlags: Partial<Record<AreaKey, boolean>> = {};

    if (cfg) {
      const [ordRes, subRes, manRes, vipRes] = await Promise.all([
        supabaseRest(
          `orders?select=id,product_id,area,billing_type,amount,status,created_at,paid_at,access_type,expires_at&user_id=eq.${uidEncoded}&order=created_at.desc&limit=50`,
          'GET'
        ).then((r) =>
          r.ok
            ? r
            : supabaseRest(
                `orders?select=id,product_id,area,billing_type,amount,status,created_at,paid_at&user_id=eq.${uidEncoded}&order=created_at.desc&limit=50`,
                'GET'
              )
        ),
        supabaseRest(
          `subscriptions?select=id,product_id,area,product_name,amount,billing_type,status,started_at,expires_at,created_at&user_id=eq.${uidEncoded}&limit=50`,
          'GET'
        ),
        supabaseRest(
          `category_manual_access?select=*&user_id=eq.${uidEncoded}&order=granted_at.desc&limit=30`,
          'GET'
        ),
        supabaseRest(
          `user_vip_access?select=user_id,active,all_areas,areas,granted_by,note,expires_at,created_at,updated_at&user_id=eq.${uidEncoded}&limit=1`,
          'GET'
        ),
      ]);

      if (ordRes.ok && Array.isArray(ordRes.data)) {
        for (const r of ordRes.data as Record<string, unknown>[]) {
          classifiedPayments.push(
            classifyOrderOrSubscription(
              {
                id: String(r.id),
                area: r.area ? String(r.area) : null,
                billingType: r.billing_type ? String(r.billing_type) : null,
                accessType: r.access_type ? String(r.access_type) : null,
                status: r.status ? String(r.status) : null,
                amount: r.amount !== undefined && r.amount !== null ? Number(r.amount) : null,
                createdAt: r.created_at ? String(r.created_at) : null,
                paidAt: r.paid_at ? String(r.paid_at) : null,
                expiresAt: r.expires_at ? String(r.expires_at) : null,
                source: 'supabase_order',
              },
              nowMs
            )
          );
        }
      }

      if (subRes.ok && Array.isArray(subRes.data)) {
        for (const r of subRes.data as Record<string, unknown>[]) {
          classifiedPayments.push(
            classifyOrderOrSubscription(
              {
                id: `sub-${String(r.id)}`,
                area: r.area ? String(r.area) : null,
                productName: r.product_name ? String(r.product_name) : null,
                billingType: r.billing_type ? String(r.billing_type) : 'SUBSCRIPTION',
                accessType: 'subscription',
                status: r.status ? String(r.status) : 'ACTIVE',
                amount: r.amount !== undefined && r.amount !== null ? Number(r.amount) : null,
                createdAt: r.created_at ? String(r.created_at) : null,
                paidAt: r.started_at ? String(r.started_at) : null,
                expiresAt: r.expires_at ? String(r.expires_at) : null,
                source: 'supabase_subscription',
              },
              nowMs
            )
          );
        }
      }

      if (manRes.ok && Array.isArray(manRes.data)) {
        for (const r of manRes.data as Record<string, unknown>[]) {
          manualRows.push(mapManualAccessRow(r));
        }
      }

      if (vipRes.ok && Array.isArray(vipRes.data) && vipRes.data.length > 0) {
        const r = vipRes.data[0] as Record<string, unknown>;
        const sbAreas = Array.isArray(r.areas)
          ? r.areas.map(String).filter((a): a is AreaKey => isArea(a))
          : [];
        supabaseVipRecord = {
          uid: String(r.user_id || uid),
          active: Boolean(r.active),
          allAreas: Boolean(r.all_areas),
          areas: sbAreas,
          grantedBy: String(r.granted_by || ''),
          note: r.note ? String(r.note) : undefined,
          expiresAt: r.expires_at ? String(r.expires_at) : null,
          updatedAtMs: r.updated_at ? Date.parse(String(r.updated_at)) || undefined : undefined,
        };
      }
    }

    if (firebaseProjectId && token) {
      const dbPath = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseProjectId
      )}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents`;
      const [vipDocResp, memDocResp] = await Promise.all([
        fetch(`${dbPath}/vipAccess/${uidEncoded}`, {
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => null),
        fetch(`${dbPath}/centralMemberships/${uidEncoded}`, {
          headers: { Authorization: `Bearer ${token}` },
        }).catch(() => null),
      ]);

      if (vipDocResp && vipDocResp.ok) {
        const vipJson = (await vipDocResp.json().catch(() => null)) as {
          fields?: {
            uid?: { stringValue?: string };
            active?: { booleanValue?: boolean };
            allAreas?: { booleanValue?: boolean };
            areas?: { arrayValue?: { values?: Array<{ stringValue?: string }> } };
            grantedBy?: { stringValue?: string };
            expiresAt?: { stringValue?: string };
            updatedAt?: { timestampValue?: string; integerValue?: string };
          };
        } | null;
        if (vipJson?.fields) {
          const f = vipJson.fields;
          firestoreVipRecord = {
            uid: String(f.uid?.stringValue || uid),
            active: Boolean(f.active?.booleanValue),
            allAreas: Boolean(f.allAreas?.booleanValue),
            areas: (f.areas?.arrayValue?.values || [])
              .map((v) => v.stringValue)
              .filter((a): a is AreaKey => isArea(a)),
            grantedBy: String(f.grantedBy?.stringValue || ''),
            expiresAt: f.expiresAt?.stringValue ? String(f.expiresAt.stringValue) : null,
            updatedAtMs: parseFirestoreTimestamp(f.updatedAt),
          };
        }
      }

      if (memDocResp && memDocResp.ok) {
        const memJson = (await memDocResp.json().catch(() => null)) as {
          fields?: {
            treinamentoEnabled?: { booleanValue?: boolean };
            nutricaoEnabled?: { booleanValue?: boolean };
            marketingEnabled?: { booleanValue?: boolean };
          };
        } | null;
        if (memJson?.fields) {
          membershipFlags.treinamento = Boolean(memJson.fields.treinamentoEnabled?.booleanValue);
          membershipFlags.nutricao = Boolean(memJson.fields.nutricaoEnabled?.booleanValue);
          membershipFlags.marketing = Boolean(memJson.fields.marketingEnabled?.booleanValue);
        }
      }
    }

    let adminVipRecord = firestoreVipRecord;
    if (
      supabaseVipRecord &&
      (!adminVipRecord ||
        (supabaseVipRecord.updatedAtMs || 0) >= (adminVipRecord.updatedAtMs || 0))
    ) {
      adminVipRecord = supabaseVipRecord;
    }

    const vipEval = resolveEffectiveVipStatus({
      adminVipRecord,
      payments: classifiedPayments,
      nowMs,
    });

    const activeSet = new Set<AreaKey>();
    const expiredSet = new Set<AreaKey>();

    for (const area of AREAS) {
      const paidActive = classifiedPayments.some(
        (p) => p.area === area && p.accessStatus === 'Ativo'
      );
      const manualActive = manualRows.some(
        (m) => m.category === area && evaluateManualAccess(m, nowMs).isActive
      );
      const fsActive = Boolean(membershipFlags[area]);
      const vipCovers = vipEval.isVip && vipEval.coveredAreas.includes(area);

      if (paidActive || manualActive || fsActive || vipCovers) {
        activeSet.add(area);
      } else {
        const paidExpired = classifiedPayments.some(
          (p) => p.area === area && p.accessStatus === 'Expirado'
        );
        const manualExpired = manualRows.some(
          (m) =>
            m.category === area &&
            m.active === true &&
            evaluateManualAccess(m, nowMs).status === 'Expirado'
        );
        if (paidExpired || manualExpired || vipEval.status === 'Expirado') {
          expiredSet.add(area);
        }
      }
    }

    return {
      isVip: vipEval.isVip,
      vipCoveredAreas: vipEval.coveredAreas,
      activeCategories: [...activeSet],
      expiredCategories: [...expiredSet],
      supabaseConnected: Boolean(cfg),
    };
  }

  // --- 1. Central de Notificações do Usuário ---
  router.get('/notifications/mine', requireSignedInUser, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.signedInUser;
    if (!actor) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }

    const eligibility = await resolveViewerEligibility(actor.uid, actor.token);
    if (!eligibility.supabaseConnected) {
      res.json({
        notifications: [],
        unreadCount: 0,
        activeCategories: eligibility.activeCategories,
        expiredCategories: eligibility.expiredCategories,
        isVip: eligibility.isVip,
        supabaseConnected: false,
      });
      return;
    }

    const uidEncoded = encodeURIComponent(actor.uid);
    const [notifRes, readsRes] = await Promise.all([
      supabaseRest(
        'platform_notifications?select=*&order=created_at.desc&limit=120',
        'GET'
      ),
      supabaseRest(
        `notification_reads?select=notification_id,read_at&user_id=eq.${uidEncoded}&limit=200`,
        'GET'
      ),
    ]);

    const readAtMap = new Map<string, string>();
    if (readsRes.ok && Array.isArray(readsRes.data)) {
      for (const row of readsRes.data as Record<string, unknown>[]) {
        const nid = String(row.notification_id || '');
        if (nid) readAtMap.set(nid, String(row.read_at || new Date().toISOString()));
      }
    }

    const visibleRaw: Record<string, unknown>[] = [];
    const uidPool: string[] = [];
    if (notifRes.ok && Array.isArray(notifRes.data)) {
      for (const raw of notifRes.data as Record<string, unknown>[]) {
        const preMapped = mapNotificationRow(raw, readAtMap);
        if (
          isNotificationVisibleToUser({
            notification: {
              scope: preMapped.scope,
              category: preMapped.category,
              recipientUid: preMapped.recipientUid,
            },
            activeCategories: eligibility.activeCategories,
            isVip: eligibility.isVip,
            vipCoveredAreas: eligibility.vipCoveredAreas,
            viewerUid: actor.uid,
          })
        ) {
          visibleRaw.push(raw);
          if (raw.sender_uid) uidPool.push(String(raw.sender_uid));
          if (raw.recipient_uid) uidPool.push(String(raw.recipient_uid));
        }
      }
    }

    const namesByUid = await fetchPlatformNamesByUids(uidPool);
    const visible: PlatformNotificationItem[] = visibleRaw.map((raw) =>
      mapNotificationRow(raw, readAtMap, namesByUid)
    );

    const unreadCount = visible.reduce((acc, item) => acc + (item.read ? 0 : 1), 0);

    res.json({
      notifications: visible,
      unreadCount,
      activeCategories: eligibility.activeCategories,
      expiredCategories: eligibility.expiredCategories,
      isVip: eligibility.isVip,
      supabaseConnected: true,
    });
  });

  router.post(
    '/notifications/:id/read',
    requireSignedInUser,
    async (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const actor = req.signedInUser;
      const id = String(req.params.id || '');
      if (!actor) {
        res.status(401).json({ error: 'Sessão não autenticada.' });
        return;
      }
      if (!/^[0-9a-f-]{36}$/i.test(id)) {
        res.status(400).json({ error: 'Identificador de notificação inválido.' });
        return;
      }
      if (!getSupabaseApiConfig()) {
        res.status(503).json({ error: 'Supabase não configurado.' });
        return;
      }

      const [notifRes, eligibility] = await Promise.all([
        supabaseRest(`platform_notifications?select=*&id=eq.${id}&limit=1`, 'GET'),
        resolveViewerEligibility(actor.uid, actor.token),
      ]);
      if (!notifRes.ok || !Array.isArray(notifRes.data) || notifRes.data.length === 0) {
        res.status(404).json({ error: 'Notificação não encontrada.' });
        return;
      }

      const item = mapNotificationRow(notifRes.data[0] as Record<string, unknown>);
      const allowed = isNotificationVisibleToUser({
        notification: {
          scope: item.scope,
          category: item.category,
          recipientUid: item.recipientUid,
        },
        activeCategories: eligibility.activeCategories,
        isVip: eligibility.isVip,
        vipCoveredAreas: eligibility.vipCoveredAreas,
        viewerUid: actor.uid,
      });

      if (!allowed) {
        res.status(403).json({ error: 'Você não tem acesso a esta notificação.' });
        return;
      }

      const readAt = new Date().toISOString();
      await supabaseRest(
        'notification_reads?on_conflict=notification_id,user_id',
        'POST',
        {
          notification_id: id,
          user_id: actor.uid,
          read_at: readAt,
        },
        { Prefer: 'resolution=merge-duplicates,return=representation' }
      );

      res.json({ ok: true, id, readAt });
    }
  );

  router.post(
    '/notifications/read-all',
    requireSignedInUser,
    async (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const actor = req.signedInUser;
      if (!actor) {
        res.status(401).json({ error: 'Sessão não autenticada.' });
        return;
      }
      if (!getSupabaseApiConfig()) {
        res.status(503).json({ error: 'Supabase não configurado.' });
        return;
      }

      const eligibility = await resolveViewerEligibility(actor.uid, actor.token);
      const uidEncoded = encodeURIComponent(actor.uid);
      const [notifRes, readsRes] = await Promise.all([
        supabaseRest('platform_notifications?select=*&order=created_at.desc&limit=120', 'GET'),
        supabaseRest(
          `notification_reads?select=notification_id&user_id=eq.${uidEncoded}&limit=200`,
          'GET'
        ),
      ]);

      const alreadyRead = new Set<string>();
      if (readsRes.ok && Array.isArray(readsRes.data)) {
        for (const r of readsRes.data as Record<string, unknown>[]) {
          const nid = String(r.notification_id || '');
          if (nid) alreadyRead.add(nid);
        }
      }

      const readAt = new Date().toISOString();
      const rowsToInsert: Array<{ notification_id: string; user_id: string; read_at: string }> = [];
      if (notifRes.ok && Array.isArray(notifRes.data)) {
        for (const raw of notifRes.data as Record<string, unknown>[]) {
          const mapped = mapNotificationRow(raw);
          if (alreadyRead.has(mapped.id)) continue;
          const allowed = isNotificationVisibleToUser({
            notification: {
              scope: mapped.scope,
              category: mapped.category,
              recipientUid: mapped.recipientUid,
            },
            activeCategories: eligibility.activeCategories,
            isVip: eligibility.isVip,
            vipCoveredAreas: eligibility.vipCoveredAreas,
            viewerUid: actor.uid,
          });
          if (allowed) {
            rowsToInsert.push({
              notification_id: mapped.id,
              user_id: actor.uid,
              read_at: readAt,
            });
          }
        }
      }

      if (rowsToInsert.length > 0) {
        await supabaseRest(
          'notification_reads?on_conflict=notification_id,user_id',
          'POST',
          rowsToInsert,
          { Prefer: 'resolution=merge-duplicates,return=representation' }
        );
      }

      res.json({ ok: true, markedCount: rowsToInsert.length, readAt });
    }
  );

  // --- 2. Publicação de Notificações (Admin Global ou Responsável Técnico da Categoria) ---
  const createNotificationSchema = z.object({
    scope: z.enum(['general', 'category', 'private']),
    category: z.enum(['treinamento', 'nutricao', 'marketing']).nullable().optional(),
    recipientUids: z.array(z.string().regex(/^[a-zA-Z0-9_-]{2,128}$/)).max(100).optional(),
    recipientsMeta: z
      .record(
        z.string(),
        z.object({
          name: z.string().max(80).optional(),
          email: z.string().max(254).optional(),
        })
      )
      .optional(),
    title: z.string().trim().min(2).max(140),
    message: z.string().trim().min(4).max(2000),
    linkRoute: z.string().trim().max(80).nullable().optional(),
    linkLabel: z.string().trim().max(60).nullable().optional(),
    senderName: z.string().trim().max(80).optional(),
  });

  router.post('/notifications', requireVerifiedUser, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.verifiedUser;
    if (!actor) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }
    const parsed = createNotificationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Preencha título e mensagem válidos para a notificação.' });
      return;
    }

    const { scope, category = null, recipientUids = [], title, message } = parsed.data;

    if (scope === 'general') {
      if (!actor.isAdmin) {
        res.status(403).json({
          error: 'Apenas o administrador geral pode publicar notificações gerais da plataforma.',
        });
        return;
      }
    } else if (scope === 'category') {
      if (!category) {
        res.status(400).json({ error: 'Selecione a categoria da notificação.' });
        return;
      }
      if (!actor.isAdmin && actor.leadArea !== category) {
        res.status(403).json({
          error: 'Você só pode enviar notificações exclusivas para a sua própria categoria.',
        });
        return;
      }
    } else if (scope === 'private') {
      const cleanUids = deduplicateRecipientUids(recipientUids);
      if (cleanUids.length === 0) {
        res.status(400).json({ error: 'Selecione ao menos um destinatário.' });
        return;
      }
      if (category) {
        if (!actor.isAdmin && actor.leadArea !== category) {
          res.status(403).json({
            error: 'Você só pode enviar notificações individuais na sua própria categoria.',
          });
          return;
        }
      } else if (!actor.isAdmin) {
        res.status(403).json({
          error: 'Notificações individuais sem categoria exigem permissão de administrador.',
        });
        return;
      }
    }

    if (!getSupabaseApiConfig()) {
      res.status(503).json({ error: 'Supabase não configurado no servidor.' });
      return;
    }

    const defaultRoute: NexusRoute =
      category ? CENTRAL_AREA_ROUTES[category] : '/';
    const requestedRoute = parsed.data.linkRoute as NexusRoute | null | undefined;
    const linkRoute: NexusRoute | null =
      requestedRoute && ALLOWED_NOTIFICATION_ROUTES.has(requestedRoute)
        ? requestedRoute
        : category
          ? defaultRoute
          : null;
    const linkLabel =
      parsed.data.linkLabel?.trim() ||
      (category ? `Abrir ${CENTRAL_AREA_LABELS[category]}` : linkRoute ? 'Abrir conteúdo' : null);

    const actorNames = await fetchPlatformNamesByUids([actor.uid, ...recipientUids]);
    const actorProfile = actorNames.get(actor.uid);
    const senderName = pickBestPersonDisplayName({
      storedName: parsed.data.senderName,
      profileName: actor.name || actorProfile?.displayName,
      associatedEmail: actor.email,
      fallback: actor.isAdmin
        ? 'Administração NEXUSFIT'
        : category
          ? `Responsável · ${CENTRAL_AREA_LABELS[category]}`
          : 'Equipe NEXUSFIT',
    }).slice(0, 80);

    const nowIso = new Date().toISOString();

    if (scope === 'private') {
      const uniqueUids = deduplicateRecipientUids(recipientUids);
      const rows = uniqueUids.map((uid) => {
        const meta = parsed.data.recipientsMeta?.[uid];
        const recProfile = actorNames.get(uid);
        const recName = pickBestPersonDisplayName({
          storedName: meta?.name,
          profileName: recProfile?.displayName,
          associatedEmail: meta?.email || recProfile?.email,
          fallback: 'Usuário NEXUSFIT',
        }).slice(0, 80);
        return {
          scope: 'private',
          category,
          recipient_uid: uid,
          recipient_email: (meta?.email || recProfile?.email || '').trim().slice(0, 254) || null,
          recipient_name: recName,
          title,
          message,
          link_route: linkRoute,
          link_label: linkLabel,
          sender_uid: actor.uid,
          sender_email: actor.email,
          sender_name: senderName,
          created_at: nowIso,
        };
      });
      const inserted = await supabaseRest('platform_notifications', 'POST', rows);
      if (!inserted.ok || !Array.isArray(inserted.data)) {
        res.status(502).json({ error: 'Não foi possível publicar as notificações individuais.' });
        return;
      }
      res.status(201).json({
        ok: true,
        notifications: (inserted.data as Record<string, unknown>[]).map((r) =>
          mapNotificationRow(r)
        ),
      });
      return;
    }

    const row = {
      scope,
      category: scope === 'category' ? category : null,
      recipient_uid: null,
      recipient_email: null,
      recipient_name: null,
      title,
      message,
      link_route: linkRoute,
      link_label: linkLabel,
      sender_uid: actor.uid,
      sender_email: actor.email,
      sender_name: senderName,
      created_at: nowIso,
    };

    const inserted = await supabaseRest('platform_notifications', 'POST', row);
    if (!inserted.ok || !Array.isArray(inserted.data) || inserted.data.length === 0) {
      res.status(502).json({ error: 'Não foi possível publicar a notificação.' });
      return;
    }

    res.status(201).json({
      ok: true,
      notifications: [mapNotificationRow(inserted.data[0] as Record<string, unknown>)],
    });
  });

  // --- 3. Gerenciamento de Usuários por Categoria + Acesso Manual + Logs ---
  router.get('/central/:area/members', requireVerifiedUser, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.verifiedUser;
    const area = req.params.area;
    if (!actor) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }
    if (!isArea(area)) {
      res.status(400).json({ error: 'Categoria inválida.' });
      return;
    }
    if (!actor.isAdmin && actor.leadArea !== area) {
      res.status(403).json({
        error: 'Você só pode consultar e gerenciar os usuários da sua própria categoria.',
      });
      return;
    }

    const rawQ = String(req.query.q || '').trim().slice(0, 80);
    const cfg = getSupabaseApiConfig();
    const nowMs = Date.now();

    interface UserDirectoryAccumulator {
      uid: string;
      displayName: string;
      email: string;
      photoURL?: string;
    }
    const usersMap = new Map<string, UserDirectoryAccumulator>();
    const paidByUid = new Map<
      string,
      { active: boolean; expired: boolean; pending: boolean; summary: string | null; expiresAt: string | null }
    >();
    const manualByUid = new Map<string, ManualCategoryAccessItem>();
    const vipByUid = new Map<string, VipAccessRecord>();
    const logs: CategoryAccessLogItem[] = [];

    if (cfg) {
      const [usersRes, ordRes, subRes, manRes, vipRes, logsRes] = await Promise.all([
        supabaseRest(
          'platform_users?select=uid,email,display_name,photo_url&order=display_name.asc&limit=300',
          'GET'
        ),
        supabaseRest(
          `orders?select=id,user_id,customer_name,customer_email,area,amount,status,paid_at,created_at,expires_at&area=in.(${area},vip)&order=created_at.desc&limit=300`,
          'GET'
        ).then((r) =>
          r.ok
            ? r
            : supabaseRest(
                `orders?select=id,user_id,customer_name,customer_email,area,amount,status,paid_at,created_at&area=in.(${area},vip)&order=created_at.desc&limit=300`,
                'GET'
              )
        ),
        supabaseRest(
          `subscriptions?select=id,user_id,area,product_name,status,expires_at,started_at,created_at&area=eq.${area}&limit=200`,
          'GET'
        ),
        supabaseRest(
          `category_manual_access?select=*&category=eq.${area}&order=updated_at.desc&limit=250`,
          'GET'
        ),
        supabaseRest(
          'user_vip_access?select=user_id,active,all_areas,areas,granted_by,expires_at,updated_at&limit=250',
          'GET'
        ),
        supabaseRest(
          `category_access_logs?select=*&category=eq.${area}&order=created_at.desc&limit=60`,
          'GET'
        ),
      ]);

      if (usersRes.ok && Array.isArray(usersRes.data)) {
        for (const r of usersRes.data as Record<string, unknown>[]) {
          const uid = String(r.uid || '').trim();
          if (!uid) continue;
          usersMap.set(uid, {
            uid,
            displayName: String(r.display_name || 'Usuário NEXUSFIT'),
            email: String(r.email || ''),
            photoURL: r.photo_url ? String(r.photo_url) : undefined,
          });
        }
      }

      const mergePaymentForUser = (
        uid: string,
        classified: ClassifiedPaymentRecord,
        fallbackName?: string,
        fallbackEmail?: string
      ) => {
        if (!uid) return;
        if (!usersMap.has(uid) && (fallbackName || fallbackEmail)) {
          usersMap.set(uid, {
            uid,
            displayName: fallbackName || 'Usuário NEXUSFIT',
            email: fallbackEmail || '',
          });
        }
        if (classified.area === 'vip') {
          if (classified.accessStatus === 'VIP' || classified.accessStatus === 'Ativo') {
            vipByUid.set(uid, {
              uid,
              active: true,
              allAreas: true,
              areas: ['treinamento', 'nutricao', 'marketing'],
              grantedBy: 'Plano Nexus VIP',
              expiresAt: classified.expiresAt,
            });
          }
          return;
        }
        const cur = paidByUid.get(uid) || {
          active: false,
          expired: false,
          pending: false,
          summary: null,
          expiresAt: null,
        };
        if (classified.accessStatus === 'Ativo') {
          cur.active = true;
          cur.summary = classified.serviceName;
          cur.expiresAt = classified.expiresAt ?? cur.expiresAt;
        } else if (classified.accessStatus === 'Pendente' && !cur.active) {
          cur.pending = true;
          cur.summary = cur.summary || classified.serviceName;
        } else if (classified.accessStatus === 'Expirado' && !cur.active) {
          cur.expired = true;
          cur.summary = cur.summary || classified.serviceName;
          cur.expiresAt = cur.expiresAt || classified.expiresAt;
        }
        paidByUid.set(uid, cur);
      };

      if (ordRes.ok && Array.isArray(ordRes.data)) {
        for (const r of ordRes.data as Record<string, unknown>[]) {
          const uid = String(r.user_id || '').trim();
          if (!uid) continue;
          const classified = classifyOrderOrSubscription(
            {
              id: String(r.id),
              area: r.area ? String(r.area) : null,
              status: r.status ? String(r.status) : null,
              amount: r.amount !== undefined && r.amount !== null ? Number(r.amount) : null,
              createdAt: r.created_at ? String(r.created_at) : null,
              paidAt: r.paid_at ? String(r.paid_at) : null,
              expiresAt: r.expires_at ? String(r.expires_at) : null,
              source: 'supabase_order',
            },
            nowMs
          );
          mergePaymentForUser(
            uid,
            classified,
            r.customer_name ? String(r.customer_name) : undefined,
            r.customer_email ? String(r.customer_email) : undefined
          );
        }
      }

      if (subRes.ok && Array.isArray(subRes.data)) {
        for (const r of subRes.data as Record<string, unknown>[]) {
          const uid = String(r.user_id || '').trim();
          if (!uid) continue;
          const classified = classifyOrderOrSubscription(
            {
              id: `sub-${String(r.id)}`,
              area: r.area ? String(r.area) : null,
              productName: r.product_name ? String(r.product_name) : null,
              accessType: 'subscription',
              status: r.status ? String(r.status) : null,
              createdAt: r.created_at ? String(r.created_at) : null,
              paidAt: r.started_at ? String(r.started_at) : null,
              expiresAt: r.expires_at ? String(r.expires_at) : null,
              source: 'supabase_subscription',
            },
            nowMs
          );
          mergePaymentForUser(uid, classified);
        }
      }

      if (manRes.ok && Array.isArray(manRes.data)) {
        for (const r of manRes.data as Record<string, unknown>[]) {
          const item = mapManualAccessRow(r);
          if (!item.userId) continue;
          if (!usersMap.has(item.userId)) {
            usersMap.set(item.userId, {
              uid: item.userId,
              displayName: item.userName,
              email: item.userEmail,
            });
          }
          // Prioriza registro ativo; caso não exista, guarda o mais recente
          const existing = manualByUid.get(item.userId);
          if (!existing || (item.active && !existing.active)) {
            manualByUid.set(item.userId, item);
          }
        }
      }

      if (vipRes.ok && Array.isArray(vipRes.data)) {
        for (const r of vipRes.data as Record<string, unknown>[]) {
          const uid = String(r.user_id || '').trim();
          if (!uid) continue;
          vipByUid.set(uid, {
            uid,
            active: Boolean(r.active),
            allAreas: Boolean(r.all_areas),
            areas: Array.isArray(r.areas)
              ? r.areas.map(String).filter((a): a is AreaKey => isArea(a))
              : [],
            grantedBy: String(r.granted_by || ''),
            expiresAt: r.expires_at ? String(r.expires_at) : null,
          });
        }
      }

      if (logsRes.ok && Array.isArray(logsRes.data)) {
        for (const r of logsRes.data as Record<string, unknown>[]) {
          const mappedLog = mapAccessLogRow(r);
          const actorUser = usersMap.get(mappedLog.actorUid);
          const targetUser = usersMap.get(mappedLog.userId);
          mappedLog.actorName = pickBestPersonDisplayName({
            storedName: mappedLog.actorName,
            profileName: actorUser?.displayName,
            associatedEmail: mappedLog.actorEmail || actorUser?.email,
            fallback: 'Responsável NEXUSFIT',
          });
          mappedLog.userName = pickBestPersonDisplayName({
            storedName: mappedLog.userName,
            profileName: targetUser?.displayName,
            associatedEmail: mappedLog.userEmail || targetUser?.email,
            fallback: 'Usuário NEXUSFIT',
          });
          logs.push(mappedLog);
        }
      }

      for (const [uid, mItem] of manualByUid.entries()) {
        const grantor = usersMap.get(mItem.grantedByUid);
        const targetUser = usersMap.get(uid);
        mItem.grantedByName = pickBestPersonDisplayName({
          storedName: mItem.grantedByName,
          profileName: grantor?.displayName,
          associatedEmail: mItem.grantedByEmail || grantor?.email,
          fallback: 'Responsável NEXUSFIT',
        });
        mItem.userName = pickBestPersonDisplayName({
          storedName: mItem.userName,
          profileName: targetUser?.displayName,
          associatedEmail: mItem.userEmail || targetUser?.email,
          fallback: 'Usuário NEXUSFIT',
        });
      }
    }

    // Enriquece com Firestore (centralMemberships, vipAccess e users quando admin)
    const firestoreFlagsByUid = new Map<string, boolean>();
    if (firebaseProjectId) {
      const dbPath = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseProjectId
      )}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents`;

      const reqs: Array<Promise<globalThis.Response | null>> = [
        fetch(`${dbPath}/centralMemberships?pageSize=200`, {
          headers: { Authorization: `Bearer ${actor.token}` },
        }).catch(() => null),
        fetch(`${dbPath}/vipAccess?pageSize=200`, {
          headers: { Authorization: `Bearer ${actor.token}` },
        }).catch(() => null),
      ];
      if (actor.isAdmin) {
        reqs.push(
          fetch(`${dbPath}/users?pageSize=200`, {
            headers: { Authorization: `Bearer ${actor.token}` },
          }).catch(() => null)
        );
      }

      const [memResp, vipDocResp, usersDocResp] = await Promise.all(reqs);

      if (memResp && memResp.ok) {
        const json = (await memResp.json().catch(() => null)) as {
          documents?: Array<{
            name?: string;
            fields?: Record<string, { stringValue?: string; booleanValue?: boolean }>;
          }>;
        } | null;
        const flagKey =
          area === 'treinamento'
            ? 'treinamentoEnabled'
            : area === 'nutricao'
              ? 'nutricaoEnabled'
              : 'marketingEnabled';
        for (const d of json?.documents || []) {
          const f = d.fields;
          if (!f) continue;
          const uid = String(f.uid?.stringValue || d.name?.split('/').pop() || '').trim();
          if (!uid) continue;
          if (!usersMap.has(uid)) {
            usersMap.set(uid, {
              uid,
              displayName: String(f.displayName?.stringValue || 'Aluno NEXUSFIT'),
              email: String(f.email?.stringValue || ''),
              photoURL: f.photoURL?.stringValue ? String(f.photoURL.stringValue) : undefined,
            });
          }
          if (Boolean(f[flagKey]?.booleanValue)) {
            firestoreFlagsByUid.set(uid, true);
          }
        }
      }

      if (vipDocResp && vipDocResp.ok) {
        const json = (await vipDocResp.json().catch(() => null)) as {
          documents?: Array<{
            name?: string;
            fields?: {
              uid?: { stringValue?: string };
              active?: { booleanValue?: boolean };
              allAreas?: { booleanValue?: boolean };
              areas?: { arrayValue?: { values?: Array<{ stringValue?: string }> } };
              grantedBy?: { stringValue?: string };
              expiresAt?: { stringValue?: string };
            };
          }>;
        } | null;
        for (const d of json?.documents || []) {
          const f = d.fields;
          if (!f) continue;
          const uid = String(f.uid?.stringValue || d.name?.split('/').pop() || '').trim();
          if (!uid || vipByUid.has(uid)) continue;
          vipByUid.set(uid, {
            uid,
            active: Boolean(f.active?.booleanValue),
            allAreas: Boolean(f.allAreas?.booleanValue),
            areas: (f.areas?.arrayValue?.values || [])
              .map((v) => v.stringValue)
              .filter((a): a is AreaKey => isArea(a)),
            grantedBy: String(f.grantedBy?.stringValue || ''),
            expiresAt: f.expiresAt?.stringValue ? String(f.expiresAt.stringValue) : null,
          });
        }
      }

      if (usersDocResp && usersDocResp.ok) {
        const json = (await usersDocResp.json().catch(() => null)) as {
          documents?: Array<{
            name?: string;
            fields?: Record<string, { stringValue?: string }>;
          }>;
        } | null;
        for (const d of json?.documents || []) {
          const f = d.fields;
          if (!f) continue;
          const uid = String(f.uid?.stringValue || d.name?.split('/').pop() || '').trim();
          if (!uid) continue;
          if (!usersMap.has(uid)) {
            usersMap.set(uid, {
              uid,
              displayName: String(f.displayName?.stringValue || 'Membro NEXUSFIT'),
              email: String(f.email?.stringValue || ''),
              photoURL: f.photoURL?.stringValue ? String(f.photoURL.stringValue) : undefined,
            });
          }
        }
      }
    }

    const allSummaries: CategoryMemberSummaryItem[] = [];

    for (const user of usersMap.values()) {
      const paidInfo = paidByUid.get(user.uid);
      const manualItem = manualByUid.get(user.uid) || null;
      const vipItem = vipByUid.get(user.uid) || null;

      const vipEval = resolveEffectiveVipStatus({
        adminVipRecord: vipItem,
        nowMs,
      });
      const vipActive = vipEval.isVip && vipEval.coveredAreas.includes(area);

      const manualEval = evaluateManualAccess(manualItem, nowMs);
      const manualActive = manualEval.isActive;
      const paidActive = Boolean(paidInfo?.active);

      const originsResult = resolveCategoryMemberOrigins({
        paidActive,
        manualActive,
        vipActive,
      });

      let statusLabel: CategoryMemberSummaryItem['statusLabel'] = 'Sem acesso';
      if (vipActive && !paidActive && !manualActive) {
        statusLabel = 'VIP';
      } else if (originsResult.hasActiveAccess) {
        statusLabel = vipActive ? 'VIP' : 'Ativo';
      } else if (paidInfo?.pending) {
        statusLabel = 'Pendente';
      } else if (
        manualEval.status === 'Expirado' ||
        paidInfo?.expired ||
        (vipEval.status === 'Expirado' && vipEval.coveredAreas.includes(area))
      ) {
        statusLabel = 'Expirado';
      } else if (firestoreFlagsByUid.get(user.uid)) {
        statusLabel = 'Ativo';
      }

      const effectiveExpiresAt =
        manualActive && manualItem?.expiresAt
          ? manualItem.expiresAt
          : paidActive && paidInfo?.expiresAt
            ? paidInfo.expiresAt
            : vipActive && vipEval.expiresAt
              ? vipEval.expiresAt
              : manualItem?.expiresAt ?? paidInfo?.expiresAt ?? null;

      allSummaries.push({
        uid: user.uid,
        displayName: user.displayName,
        email: user.email,
        photoURL: user.photoURL,
        category: area,
        hasActiveAccess: originsResult.hasActiveAccess || Boolean(firestoreFlagsByUid.get(user.uid)),
        origins: originsResult.origins,
        primaryOrigin: originsResult.primaryOrigin,
        paidActive,
        manualActive,
        vipActive,
        statusLabel,
        expiresAt: effectiveExpiresAt,
        manualGrant: manualItem,
        paidSummary: paidInfo?.summary || null,
      });
    }

    const filteredAll = filterUsersByQuery(allSummaries, rawQ).sort((a, b) =>
      a.displayName.localeCompare(b.displayName, 'pt-BR')
    );

    const members = filteredAll.filter(
      (item) =>
        item.hasActiveAccess ||
        item.statusLabel === 'Expirado' ||
        item.statusLabel === 'Pendente'
    );

    res.json({
      area,
      members,
      directory: filteredAll,
      logs,
      supabaseConnected: Boolean(cfg),
    });
  });

  const grantManualAccessSchema = z.object({
    userId: z.string().regex(/^[a-zA-Z0-9_-]{2,128}$/),
    userEmail: z.string().max(254).optional(),
    userName: z.string().max(80).optional(),
    grantType: z.enum(['cortesia', 'parceria', 'convite', 'bonificacao', 'especial']),
    reason: z.string().trim().min(3).max(400),
    expiresAt: z.string().max(40).nullable().optional(),
    actorName: z.string().trim().max(80).optional(),
  });

  router.post('/central/:area/manual-access', requireVerifiedUser, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.verifiedUser;
    const area = req.params.area;
    if (!actor) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }
    if (!isArea(area)) {
      res.status(400).json({ error: 'Categoria inválida.' });
      return;
    }
    if (!actor.isAdmin && actor.leadArea !== area) {
      res.status(403).json({
        error: 'Você só pode conceder acesso manual na sua própria categoria.',
      });
      return;
    }
    if (!getSupabaseApiConfig()) {
      res.status(503).json({ error: 'Supabase não configurado no servidor.' });
      return;
    }

    const parsed = grantManualAccessSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Preencha usuário, tipo de liberação e motivo válido (mín. 3 caracteres).',
      });
      return;
    }

    let cleanExpiresAt: string | null = null;
    if (parsed.data.expiresAt && parsed.data.expiresAt.trim()) {
      const expMs = Date.parse(parsed.data.expiresAt.trim());
      if (Number.isNaN(expMs)) {
        res.status(400).json({ error: 'Data de expiração inválida.' });
        return;
      }
      cleanExpiresAt = new Date(expMs).toISOString();
    }

    const targetUid = parsed.data.userId;
    let targetName = (parsed.data.userName || '').trim().slice(0, 80);
    let targetEmail = (parsed.data.userEmail || '').trim().toLowerCase().slice(0, 254);

    if (!targetName || !targetEmail) {
      const lookup = await supabaseRest(
        `platform_users?select=uid,display_name,email&uid=eq.${encodeURIComponent(targetUid)}&limit=1`,
        'GET'
      );
      if (lookup.ok && Array.isArray(lookup.data) && lookup.data.length > 0) {
        const u = lookup.data[0] as Record<string, unknown>;
        targetName = targetName || String(u.display_name || 'Usuário NEXUSFIT');
        targetEmail = targetEmail || String(u.email || '');
      }
    }
    const profilesByUid = await fetchPlatformNamesByUids([targetUid, actor.uid]);
    const targetProfile = profilesByUid.get(targetUid);
    const actorProfile = profilesByUid.get(actor.uid);

    targetName = pickBestPersonDisplayName({
      storedName: targetName,
      profileName: targetProfile?.displayName,
      associatedEmail: targetEmail || targetProfile?.email,
      fallback: 'Usuário NEXUSFIT',
    }).slice(0, 80);

    const actorName = pickBestPersonDisplayName({
      storedName: parsed.data.actorName,
      profileName: actor.name || actorProfile?.displayName,
      associatedEmail: actor.email,
      fallback: actor.isAdmin
        ? 'Administração NEXUSFIT'
        : `Responsável · ${CENTRAL_AREA_LABELS[area]}`,
    }).slice(0, 80);
    const nowIso = new Date().toISOString();

    // Verifica se já há acesso manual ativo para registrar action = 'update' vs 'grant'
    const existingActiveRes = await supabaseRest(
      `category_manual_access?select=id&user_id=eq.${encodeURIComponent(
        targetUid
      )}&category=eq.${area}&active=eq.true&limit=5`,
      'GET'
    );
    const hadActive =
      existingActiveRes.ok &&
      Array.isArray(existingActiveRes.data) &&
      existingActiveRes.data.length > 0;

    if (hadActive) {
      await supabaseRest(
        `category_manual_access?user_id=eq.${encodeURIComponent(
          targetUid
        )}&category=eq.${area}&active=eq.true`,
        'PATCH',
        {
          active: false,
          revoked_at: nowIso,
          revoked_by_email: actor.email,
          revocation_reason: 'Substituído por atualização de acesso manual',
          updated_at: nowIso,
        }
      );
    }

    const insertedRes = await supabaseRest('category_manual_access', 'POST', {
      user_id: targetUid,
      user_email: targetEmail,
      user_name: targetName,
      category: area,
      grant_type: parsed.data.grantType,
      reason: parsed.data.reason.trim(),
      granted_by_uid: actor.uid,
      granted_by_email: actor.email,
      granted_by_name: actorName,
      active: true,
      granted_at: nowIso,
      expires_at: cleanExpiresAt,
      updated_at: nowIso,
    });

    if (!insertedRes.ok || !Array.isArray(insertedRes.data) || insertedRes.data.length === 0) {
      res.status(502).json({ error: 'Não foi possível salvar a liberação manual no Supabase.' });
      return;
    }

    const grantItem = mapManualAccessRow(insertedRes.data[0] as Record<string, unknown>);
    const grantLabel = MANUAL_GRANT_LABELS[parsed.data.grantType];
    const validityText = cleanExpiresAt
      ? `válido até ${new Intl.DateTimeFormat('pt-BR').format(new Date(cleanExpiresAt))}`
      : 'sem prazo de expiração';

    await Promise.all([
      supabaseRest('category_access_logs', 'POST', {
        user_id: targetUid,
        user_email: targetEmail,
        user_name: targetName,
        category: area,
        action: hadActive ? 'update' : 'grant',
        grant_type: parsed.data.grantType,
        reason: parsed.data.reason.trim(),
        actor_uid: actor.uid,
        actor_email: actor.email,
        actor_name: actorName,
        expires_at: cleanExpiresAt,
        created_at: nowIso,
      }),
      supabaseRest('platform_notifications', 'POST', {
        scope: 'private',
        category: area,
        recipient_uid: targetUid,
        recipient_email: targetEmail || null,
        recipient_name: targetName,
        title: `Acesso liberado em ${CENTRAL_AREA_LABELS[area]}`,
        message: `Você recebeu uma liberação (${grantLabel}) na categoria ${CENTRAL_AREA_LABELS[area]}, ${validityText}. Motivo: ${parsed.data.reason.trim()}`,
        link_route: CENTRAL_AREA_ROUTES[area],
        link_label: `Acessar ${CENTRAL_AREA_LABELS[area]}`,
        sender_uid: actor.uid,
        sender_email: actor.email,
        sender_name: actorName,
        created_at: nowIso,
      }),
    ]);

    // Sincroniza flag existente em Firestore se o documento já existir
    if (firebaseProjectId && actor.token) {
      const flagField =
        area === 'treinamento'
          ? 'treinamentoEnabled'
          : area === 'nutricao'
            ? 'nutricaoEnabled'
            : 'marketingEnabled';
      const memUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseProjectId
      )}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/centralMemberships/${encodeURIComponent(
        targetUid
      )}?updateMask.fieldPaths=${flagField}&updateMask.fieldPaths=updatedBy`;
      await fetch(memUrl, {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${actor.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fields: {
            [flagField]: { booleanValue: true },
            updatedBy: { stringValue: actor.email },
          },
        }),
      }).catch(() => null);
    }

    res.status(201).json({
      ok: true,
      grant: grantItem,
    });
  });

  router.delete(
    '/central/:area/manual-access/:userId',
    requireVerifiedUser,
    async (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const actor = req.verifiedUser;
      const area = req.params.area;
      const targetUid = String(req.params.userId || '').trim();
      if (!actor) {
        res.status(401).json({ error: 'Sessão não autenticada.' });
        return;
      }
      if (!isArea(area) || !/^[a-zA-Z0-9_-]{2,128}$/.test(targetUid)) {
        res.status(400).json({ error: 'Parâmetros inválidos.' });
        return;
      }
      if (!actor.isAdmin && actor.leadArea !== area) {
        res.status(403).json({
          error: 'Você só pode remover acessos manuais da sua própria categoria.',
        });
        return;
      }
      if (!getSupabaseApiConfig()) {
        res.status(503).json({ error: 'Supabase não configurado no servidor.' });
        return;
      }

      const rawReason =
        (typeof req.body?.reason === 'string' && req.body.reason) ||
        (typeof req.query.reason === 'string' && req.query.reason) ||
        'Acesso manual removido pelo responsável da categoria';
      const cleanReason = rawReason.trim().slice(0, 400);
      const nowIso = new Date().toISOString();

      const existingRes = await supabaseRest(
        `category_manual_access?select=*&user_id=eq.${encodeURIComponent(
          targetUid
        )}&category=eq.${area}&active=eq.true&limit=10`,
        'GET'
      );
      if (!existingRes.ok || !Array.isArray(existingRes.data) || existingRes.data.length === 0) {
        res.status(404).json({
          error: 'Nenhum acesso manual ativo encontrado para este usuário nesta categoria.',
        });
        return;
      }

      const firstRow = mapManualAccessRow(existingRes.data[0] as Record<string, unknown>);
      const revokeRes = await supabaseRest(
        `category_manual_access?user_id=eq.${encodeURIComponent(
          targetUid
        )}&category=eq.${area}&active=eq.true`,
        'PATCH',
        {
          active: false,
          revoked_at: nowIso,
          revoked_by_email: actor.email,
          revocation_reason: cleanReason,
          updated_at: nowIso,
        }
      );
      if (!revokeRes.ok) {
        res.status(502).json({ error: 'Não foi possível revogar o acesso manual.' });
        return;
      }

      const actorProfiles = await fetchPlatformNamesByUids([actor.uid]);
      const actorName = pickBestPersonDisplayName({
        storedName: actor.name || actorProfiles.get(actor.uid)?.displayName,
        associatedEmail: actor.email,
        fallback: actor.isAdmin
          ? 'Administração NEXUSFIT'
          : `Responsável · ${CENTRAL_AREA_LABELS[area]}`,
      }).slice(0, 80);

      await supabaseRest('category_access_logs', 'POST', {
        user_id: targetUid,
        user_email: firstRow.userEmail,
        user_name: firstRow.userName,
        category: area,
        action: 'revoke',
        grant_type: firstRow.grantType,
        reason: cleanReason,
        actor_uid: actor.uid,
        actor_email: actor.email,
        actor_name: actorName,
        expires_at: firstRow.expiresAt,
        created_at: nowIso,
      });

      // Só desliga flag legado no Firestore se usuário NÃO tiver compra paga ou VIP ativo na área
      const viewerCheck = await resolveViewerEligibility(targetUid, '');
      const hasOtherSupabaseAccess = viewerCheck.activeCategories.includes(area);
      if (!hasOtherSupabaseAccess && firebaseProjectId && actor.token) {
        const flagField =
          area === 'treinamento'
            ? 'treinamentoEnabled'
            : area === 'nutricao'
              ? 'nutricaoEnabled'
              : 'marketingEnabled';
        const memUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
          firebaseProjectId
        )}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/centralMemberships/${encodeURIComponent(
          targetUid
        )}?updateMask.fieldPaths=${flagField}&updateMask.fieldPaths=updatedBy`;
        await fetch(memUrl, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${actor.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            fields: {
              [flagField]: { booleanValue: false },
              updatedBy: { stringValue: actor.email },
            },
          }),
        }).catch(() => null);
      }

      res.json({ ok: true, revoked: true });
    }
  );
}
