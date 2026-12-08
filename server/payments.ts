// NexusFit — pagamentos: produtos, checkout e painéis por área.
// Fonte de verdade dos produtos e pedidos: Supabase Postgres
// (tabelas products e orders). O preço NUNCA vem do navegador:
// a Edge Function create-payment lê o preço em products.
// Acesso do aluno: pedido PAID em orders + centralMemberships no Firestore.
// O webhook do Asaas marca o pedido como PAID; a liberação da área no
// Firestore é feita pelo responsável/admin (que já pode ligar a área) ou
// pelo site ao verificar um pedido PAID do próprio usuário.

import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  buildUserCategoriesSummary,
  CENTRAL_AREA_LEADS,
  CENTRAL_AREA_ROUTES,
  classifyOrderOrSubscription,
  deduplicateRecipientUids,
  evaluateManualAccess,
  evaluateVipStatus,
  filterUsersByQuery,
  MANUAL_GRANT_LABELS,
  NEXUS_VIP_PLAN,
  pickBestPersonDisplayName,
  resolveEffectiveVipStatus,
  type ClassifiedPaymentRecord,
  type ManualAccessInput,
  type ManualGrantReasonKey,
} from '../src/utils/nexusLogic.ts';
import type {
  NexusUserDirectoryEntry,
  UserPlanPaymentItem,
  VipAccessRecord,
} from '../src/types/nexus.ts';
import { getSupabaseApiConfig } from './storage.ts';

export type AreaKey = 'treinamento' | 'nutricao' | 'marketing';
export type ProductAreaKey = AreaKey | 'vip';
export const AREAS: AreaKey[] = ['treinamento', 'nutricao', 'marketing'];
export const AREA_LABELS: Record<AreaKey, string> = {
  treinamento: 'Treinamento',
  nutricao: 'Nutrição',
  marketing: 'Digital Fitness',
};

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

function supabaseConfig() {
  return getSupabaseApiConfig();
}

async function supabaseRest(
  path: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  body?: unknown,
  extraHeaders?: Record<string, string>
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const cfg = supabaseConfig();
  if (!cfg) return { ok: false, status: 503, data: { error: 'Supabase não configurado no servidor.' } };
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

function isArea(value: unknown): value is AreaKey {
  return value === 'treinamento' || value === 'nutricao' || value === 'marketing';
}

function isProductArea(value: unknown): value is ProductAreaKey {
  return isArea(value) || value === 'vip';
}

function defaultVipProductResponse() {
  return {
    id: NEXUS_VIP_PLAN.fallbackId,
    area: NEXUS_VIP_PLAN.area,
    name: NEXUS_VIP_PLAN.name,
    description: NEXUS_VIP_PLAN.description,
    price: NEXUS_VIP_PLAN.price,
    billing_type: NEXUS_VIP_PLAN.billingType,
    max_installments: NEXUS_VIP_PLAN.maxInstallments,
    active: true,
  };
}

function publicProduct(row: Record<string, unknown>) {
  const area = String(row.area);
  return {
    id: String(row.id),
    area,
    name: String(row.name),
    description: row.description ? String(row.description) : '',
    price: Number(row.price),
    billing_type: String(row.billing_type || 'PIX'),
    max_installments:
      typeof row.max_installments === 'number' && row.max_installments > 1
        ? row.max_installments
        : area === 'vip'
          ? 12
          : 1,
    active: Boolean(row.active),
  };
}

function publicOrder(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    product_id: row.product_id ? String(row.product_id) : null,
    area: String(row.area),
    customer_name: String(row.customer_name || ''),
    customer_email: String(row.customer_email || ''),
    billing_type: String(row.billing_type),
    installment_count:
      typeof row.installment_count === 'number' ? row.installment_count : undefined,
    amount: Number(row.amount),
    status: String(row.status),
    invoice_url: row.invoice_url ? String(row.invoice_url) : null,
    expires_at: row.expires_at ? String(row.expires_at) : null,
    created_at: String(row.created_at),
    paid_at: row.paid_at ? String(row.paid_at) : null,
  };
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

function manageableArea(actor: NonNullable<AuthedRequest['verifiedUser']>): AreaKey | 'all' | null {
  if (actor.isAdmin) return 'all';
  return actor.leadArea;
}

export function registerPaymentRoutes(
  router: express.Router,
  opts: {
    requireSignedInUser: Middleware;
    requireVerifiedUser: Middleware;
    requireAdmin: Middleware;
    firebaseProjectId?: string;
    firestoreDatabaseId?: string;
  }
): void {
  const {
    requireSignedInUser,
    requireVerifiedUser,
    requireAdmin,
    firebaseProjectId,
    firestoreDatabaseId = '(default)',
  } = opts;

  async function ensureVipProductInSupabase(): Promise<string | null> {
    const existing = await supabaseRest(
      'products?select=id,active&area=eq.vip&order=created_at.desc&limit=1',
      'GET'
    );
    if (existing.ok && Array.isArray(existing.data) && existing.data.length > 0) {
      const row = existing.data[0] as Record<string, unknown>;
      const id = String(row.id);
      if (row.active !== true) {
        await supabaseRest(`products?id=eq.${encodeURIComponent(id)}`, 'PATCH', {
          active: true,
          updated_at: new Date().toISOString(),
        }).catch(() => null);
      }
      return id;
    }
    const basePayload = {
      id: NEXUS_VIP_PLAN.fallbackId,
      area: NEXUS_VIP_PLAN.area,
      owner_uid: 'system-nexusfit',
      owner_email: 'nexusfitnessbr@gmail.com',
      name: NEXUS_VIP_PLAN.name,
      description: NEXUS_VIP_PLAN.description,
      price: NEXUS_VIP_PLAN.price,
      billing_type: NEXUS_VIP_PLAN.billingType,
      active: true,
    };
    let inserted = await supabaseRest(
      'products?on_conflict=id',
      'POST',
      {
        ...basePayload,
        max_installments: NEXUS_VIP_PLAN.maxInstallments,
        access_type: 'vip',
        duration_days: 365,
      },
      { Prefer: 'resolution=merge-duplicates,return=representation' }
    );
    if (!inserted.ok) {
      // Banco ainda sem as colunas opcionais: grava só o essencial.
      inserted = await supabaseRest('products?on_conflict=id', 'POST', basePayload, {
        Prefer: 'resolution=merge-duplicates,return=representation',
      });
    }
    if (inserted.ok && Array.isArray(inserted.data) && inserted.data.length > 0) {
      return String((inserted.data[0] as Record<string, unknown>).id);
    }
    console.error('ensureVipProductInSupabase falhou:', inserted.status, inserted.data);
    return null;
  }

  // --- Produtos públicos (só ativos, sem dados internos) ---
  router.get('/products', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const area = String(req.query.area || '');
    const cfg = supabaseConfig();

    if (!cfg) {
      if (area === 'vip' || !area) {
        res.json({ products: [defaultVipProductResponse()] });
        return;
      }
      res.status(503).json({ error: 'Produtos indisponíveis no momento. Tente novamente.' });
      return;
    }

    let query = isProductArea(area)
      ? `products?select=id,area,name,description,price,billing_type,max_installments,active&active=eq.true&area=eq.${area}&order=name.asc`
      : 'products?select=id,area,name,description,price,billing_type,max_installments,active&active=eq.true&order=area.asc,name.asc';
    let result = await supabaseRest(query, 'GET');
    if (!result.ok) {
      query = isProductArea(area)
        ? `products?select=id,area,name,description,price,billing_type,active&active=eq.true&area=eq.${area}&order=name.asc`
        : 'products?select=id,area,name,description,price,billing_type,active&active=eq.true&order=area.asc,name.asc';
      result = await supabaseRest(query, 'GET');
    }
    if (!result.ok || !Array.isArray(result.data)) {
      if (area === 'vip') {
        res.json({ products: [defaultVipProductResponse()] });
        return;
      }
      res.status(503).json({ error: 'Produtos indisponíveis no momento. Tente novamente.' });
      return;
    }
    const products = (result.data as Record<string, unknown>[]).map(publicProduct);
    if ((area === 'vip' || !area) && !products.some((p) => p.area === 'vip')) {
      products.unshift(defaultVipProductResponse());
    }
    res.json({ products });
  });

  // --- Checkout: repassa para a Edge Function create-payment (Supabase) ---
  const createPaymentSchema = z.object({
    product_id: z.string().uuid(),
    name: z.string().min(2).max(120),
    email: z.string().email().max(254),
    cpf: z.string().min(11).max(14).optional(),
    billingType: z.enum(['PIX', 'CREDIT_CARD']).default('PIX'),
    installmentCount: z.number().int().min(1).max(12).optional(),
    creditCardToken: z.string().min(10).max(500).optional(),
    creditCard: z
      .object({
        holderName: z.string().min(2).max(120),
        number: z.string().min(13).max(19),
        expiryMonth: z.string().min(1).max(2),
        expiryYear: z.string().min(2).max(4),
        ccv: z.string().min(3).max(4),
      })
      .optional(),
    creditCardHolderInfo: z
      .object({
        name: z.string().min(2).max(120),
        email: z.string().email().max(254),
        cpfCnpj: z.string().min(11).max(14),
      })
      .optional(),
    remoteIp: z.string().max(45).optional(),
    user_id: z.string().min(3).max(128).optional(),
  });

  // Checkout SOMENTE para usuário autenticado: sem login, sem pagamento.
  router.post('/payments/create', requireSignedInUser, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.signedInUser;
    if (!actor) {
      res.status(401).json({ error: 'Faça login para concluir a compra.' });
      return;
    }
    const parsed = createPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados do checkout inválidos. Confira nome, e-mail e CPF.' });
      return;
    }
    const cfg = supabaseConfig();
    if (!cfg) {
      res.status(503).json({ error: 'Pagamento indisponível no momento.' });
      return;
    }

    let targetProductId = parsed.data.product_id;
    if (targetProductId === NEXUS_VIP_PLAN.fallbackId) {
      const seededId = await ensureVipProductInSupabase();
      if (seededId) targetProductId = seededId;
    }

    const checkoutPayload: Record<string, unknown> = {
      ...parsed.data,
      product_id: targetProductId,
      // O dono do pedido é sempre o usuário autenticado (nunca o body).
      user_id: actor.uid,
    };
    if (
      parsed.data.billingType === 'CREDIT_CARD' &&
      parsed.data.installmentCount &&
      parsed.data.installmentCount > 1
    ) {
      checkoutPayload.installmentCount = parsed.data.installmentCount;
      // Lookup product price strictly from Supabase (never from browser) for installmentValue
      const prodLookup = await supabaseRest(
        `products?select=price&id=eq.${encodeURIComponent(targetProductId)}&limit=1`,
        'GET'
      );
      if (prodLookup.ok && Array.isArray(prodLookup.data) && prodLookup.data.length > 0) {
        const price = Number((prodLookup.data[0] as Record<string, unknown>).price);
        if (Number.isFinite(price) && price > 0) {
          checkoutPayload.installmentValue =
            Math.round((price / parsed.data.installmentCount) * 100) / 100;
        }
      }
    } else {
      delete checkoutPayload.installmentCount;
    }

    try {
      const resp = await fetch(`${cfg.url}/functions/v1/create-payment`, {
        method: 'POST',
        headers: {
          apikey: cfg.serviceRoleKey,
          Authorization: `Bearer ${cfg.serviceRoleKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(checkoutPayload),
      });
      const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      // Record installment_count on created order if possible
      if (
        resp.ok &&
        data.order_id &&
        checkoutPayload.installmentCount &&
        Number(checkoutPayload.installmentCount) > 1
      ) {
        await supabaseRest(
          `orders?id=eq.${encodeURIComponent(String(data.order_id))}`,
          'PATCH',
          { installment_count: Number(checkoutPayload.installmentCount) }
        ).catch(() => null);
      }
      res.status(resp.status).json(data);
    } catch {
      res.status(502).json({ error: 'Não foi possível falar com o gateway de pagamento.' });
    }
  });

  // --- Status de um pedido (polling do checkout; id é UUID, sem dados sensíveis) ---
  router.get('/orders/:id/status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const id = String(req.params.id || '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      res.status(400).json({ error: 'Pedido inválido.' });
      return;
    }
    const result = await supabaseRest(
      `orders?select=id,area,amount,billing_type,status&id=eq.${id}`,
      'GET'
    );
    if (!result.ok || !Array.isArray(result.data) || result.data.length === 0) {
      res.status(404).json({ error: 'Pedido não encontrado.' });
      return;
    }
    const row = result.data[0] as Record<string, unknown>;
    res.json({
      id: String(row.id),
      area: String(row.area),
      amount: Number(row.amount),
      billing_type: String(row.billing_type),
      status: String(row.status),
    });
  });

  // --- Pedidos do usuário logado + áreas pagas + status VIP ---
  router.get('/orders/mine', requireVerifiedUser, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.verifiedUser;
    if (!actor) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }
    const uidEncoded = encodeURIComponent(actor.uid);
    // Pedidos do usuário: pelo uid ou pelo e-mail verificado do token
    // (compra feita deslogado libera o acesso ao entrar com o mesmo e-mail).
    const emailEncoded = encodeURIComponent(actor.email.toLowerCase());
    const orFilter = `or=(user_id.eq.${uidEncoded},customer_email.eq.${emailEncoded})`;
    let result = await supabaseRest(
      `orders?select=id,product_id,area,customer_name,customer_email,billing_type,amount,status,created_at,paid_at,expires_at&${orFilter}&order=created_at.desc&limit=50`,
      'GET'
    );
    if (!result.ok) {
      result = await supabaseRest(
        `orders?select=id,product_id,area,customer_name,customer_email,billing_type,amount,status,created_at,paid_at&${orFilter}&order=created_at.desc&limit=50`,
        'GET'
      );
    }
    const orders =
      result.ok && Array.isArray(result.data)
        ? (result.data as Record<string, unknown>[]).map(publicOrder)
        : [];
    const paidStatuses = new Set(['PAID', 'CONFIRMED', 'RECEIVED']);
    const paidSet = new Set<string>();
    let hasPaidVipOrder = false;
    const nowForOrders = Date.now();
    for (const o of orders) {
      if (!paidStatuses.has(o.status.toUpperCase())) continue;
      // Acesso expirado não libera a área.
      if (o.expires_at && Date.parse(o.expires_at) <= nowForOrders) continue;
      if (o.area === 'vip') {
        hasPaidVipOrder = true;
        for (const a of AREAS) paidSet.add(a);
      } else if (isArea(o.area)) {
        paidSet.add(o.area);
      }
    }

    // Check active Supabase VIP record as well
    let hasActiveVipGrant = false;
    const [vipRes, manualRes] = await Promise.all([
      supabaseRest(
        `user_vip_access?select=active,all_areas,areas,expires_at&user_id=eq.${uidEncoded}&limit=1`,
        'GET'
      ),
      supabaseRest(
        `category_manual_access?select=category,active,expires_at&user_id=eq.${uidEncoded}&active=eq.true&limit=20`,
        'GET'
      ),
    ]);
    if (vipRes.ok && Array.isArray(vipRes.data) && vipRes.data.length > 0) {
      const r = vipRes.data[0] as Record<string, unknown>;
      const vipEval = evaluateVipStatus({
        active: Boolean(r.active),
        allAreas: Boolean(r.all_areas),
        areas: Array.isArray(r.areas) ? r.areas.map(String) : [],
        expiresAt: r.expires_at ? String(r.expires_at) : null,
      });
      if (vipEval.isVip) {
        hasActiveVipGrant = true;
        for (const a of vipEval.coveredAreas) paidSet.add(a);
      }
    }
    const nowMs = Date.now();
    if (manualRes.ok && Array.isArray(manualRes.data)) {
      for (const r of manualRes.data as Record<string, unknown>[]) {
        const cat = r.category;
        if (!isArea(cat)) continue;
        const evalRes = evaluateManualAccess(
          {
            active: Boolean(r.active),
            expiresAt: r.expires_at ? String(r.expires_at) : null,
          },
          nowMs
        );
        if (evalRes.isActive) {
          paidSet.add(cat);
        }
      }
    }

    res.json({
      orders,
      paidAreas: [...paidSet],
      isVip: hasPaidVipOrder || hasActiveVipGrant,
    });
  });

  // --- Painel do responsável: produtos da área dele ---
  router.get('/admin/products', requireVerifiedUser, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.verifiedUser;
    if (!actor) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }
    const scope = manageableArea(actor);
    if (!scope) {
      res.status(403).json({ error: 'Você não é responsável por nenhuma área.' });
      return;
    }
    const areaFilter = scope === 'all' ? '' : `&area=eq.${scope}`;
    const result = await supabaseRest(
      `products?select=id,area,owner_email,name,description,price,billing_type,active,created_at&order=area.asc,name.asc${areaFilter}`,
      'GET'
    );
    if (!result.ok || !Array.isArray(result.data)) {
      res.status(503).json({ error: 'Produtos indisponíveis no momento.' });
      return;
    }
    res.json({ products: (result.data as Record<string, unknown>[]).map(publicProduct) });
  });

  const productSchema = z.object({
    area: z.enum(['treinamento', 'nutricao', 'marketing', 'vip']),
    name: z.string().min(2).max(140),
    description: z.string().max(500).optional(),
    price: z.number().positive().max(100000),
    billing_type: z.enum(['PIX', 'CREDIT_CARD', 'BOTH']).default('BOTH'),
    max_installments: z.number().int().min(1).max(12).optional(),
    active: z.boolean().optional(),
  });

  router.post('/admin/products', requireVerifiedUser, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.verifiedUser;
    if (!actor) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }
    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados do produto inválidos.' });
      return;
    }
    const scope = manageableArea(actor);
    if (scope !== 'all' && scope !== parsed.data.area) {
      res.status(403).json({ error: 'Você só pode criar produtos da sua própria área.' });
      return;
    }
    const result = await supabaseRest('products', 'POST', {
      area: parsed.data.area,
      owner_uid: actor.uid,
      owner_email: actor.email,
      name: parsed.data.name,
      description: parsed.data.description || null,
      price: parsed.data.price,
      billing_type: parsed.data.billing_type,
      max_installments:
        parsed.data.max_installments ?? (parsed.data.area === 'vip' ? 12 : 7),
      active: parsed.data.active !== false,
    });
    if (!result.ok || !Array.isArray(result.data) || result.data.length === 0) {
      res.status(502).json({ error: 'Não foi possível criar o produto.' });
      return;
    }
    res.status(201).json({ product: publicProduct(result.data[0] as Record<string, unknown>) });
  });

  const productUpdateSchema = z.object({
    name: z.string().min(2).max(140).optional(),
    description: z.string().max(500).nullable().optional(),
    price: z.number().positive().max(100000).optional(),
    billing_type: z.enum(['PIX', 'CREDIT_CARD', 'BOTH']).optional(),
    active: z.boolean().optional(),
  });

  router.patch('/admin/products/:id', requireVerifiedUser, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.verifiedUser;
    if (!actor) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }
    const id = String(req.params.id || '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      res.status(400).json({ error: 'Produto inválido.' });
      return;
    }
    const parsed = productUpdateSchema.safeParse(req.body);
    if (!parsed.success || Object.keys(parsed.data).length === 0) {
      res.status(400).json({ error: 'Nada para atualizar.' });
      return;
    }
    // Verifica a área do produto antes de permitir a edição.
    const existing = await supabaseRest(`products?select=id,area&id=eq.${id}`, 'GET');
    if (!existing.ok || !Array.isArray(existing.data) || existing.data.length === 0) {
      res.status(404).json({ error: 'Produto não encontrado.' });
      return;
    }
    const area = String((existing.data[0] as Record<string, unknown>).area);
    const scope = manageableArea(actor);
    if (scope !== 'all' && scope !== area) {
      res.status(403).json({ error: 'Você só pode editar produtos da sua própria área.' });
      return;
    }
    const result = await supabaseRest(`products?id=eq.${id}`, 'PATCH', {
      ...parsed.data,
      updated_at: new Date().toISOString(),
    });
    if (!result.ok || !Array.isArray(result.data) || result.data.length === 0) {
      res.status(502).json({ error: 'Não foi possível atualizar o produto.' });
      return;
    }
    res.json({ product: publicProduct(result.data[0] as Record<string, unknown>) });
  });

  router.delete('/admin/products/:id', requireVerifiedUser, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.verifiedUser;
    if (!actor) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }
    const id = String(req.params.id || '');
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      res.status(400).json({ error: 'Produto inválido.' });
      return;
    }
    // Verifica a área do produto antes de permitir a exclusão.
    const existing = await supabaseRest(`products?select=id,area&id=eq.${id}`, 'GET');
    if (!existing.ok || !Array.isArray(existing.data) || existing.data.length === 0) {
      res.status(404).json({ error: 'Produto não encontrado.' });
      return;
    }
    const area = String((existing.data[0] as Record<string, unknown>).area);
    const scope = manageableArea(actor);
    if (scope !== 'all' && scope !== area) {
      res.status(403).json({ error: 'Você só pode excluir produtos da sua própria área.' });
      return;
    }
    // Não apaga produto que já vendeu: o pedido precisa dele no histórico.
    const linked = await supabaseRest(
      `orders?select=id&product_id=eq.${id}&limit=1`,
      'GET'
    );
    if (linked.ok && Array.isArray(linked.data) && linked.data.length > 0) {
      res.status(409).json({
        error: 'Não é possível excluir: já há pedidos deste produto. Desative-o em vez de excluir.',
      });
      return;
    }
    const result = await supabaseRest(`products?id=eq.${id}`, 'DELETE');
    if (!result.ok) {
      res.status(502).json({ error: 'Não foi possível excluir o produto.' });
      return;
    }
    res.json({ deleted: true });
  });

  // --- Painel do responsável: pedidos da área dele ---
  router.get('/admin/orders', requireVerifiedUser, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.verifiedUser;
    if (!actor) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }
    const scope = manageableArea(actor);
    if (!scope) {
      res.status(403).json({ error: 'Você não é responsável por nenhuma área.' });
      return;
    }
    const areaFilter = scope === 'all' ? '' : `&area=eq.${scope}`;
    const result = await supabaseRest(
      `orders?select=id,product_id,area,customer_name,customer_email,billing_type,amount,status,created_at,paid_at&order=created_at.desc&limit=50${areaFilter}`,
      'GET'
    );
    if (!result.ok || !Array.isArray(result.data)) {
      res.status(503).json({ error: 'Pedidos indisponíveis no momento.' });
      return;
    }
    res.json({ orders: (result.data as Record<string, unknown>[]).map(publicOrder) });
  });

  // --- Seed de centralStaff (admin global): cadastra os 3 responsáveis ---
  // Usa o token do próprio admin para escrever no Firestore via REST.
  router.post('/admin/seed-staff', requireAdmin, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.adminUser;
    if (!actor?.token) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }
    const projectId = firebaseProjectId?.trim();
    if (!projectId) {
      res.status(503).json({ error: 'FIREBASE_PROJECT_ID não configurado no servidor.' });
      return;
    }
    const now = new Date().toISOString();
    const results: Array<{ email: string; area: AreaKey; ok: boolean }> = [];
    for (const area of AREAS) {
      const email = CENTRAL_AREA_LEADS[area];
      const fields = {
        fields: {
          email: { stringValue: email },
          area: { stringValue: area },
          active: { booleanValue: true },
          grantedBy: { stringValue: actor.email },
          createdAt: { timestampValue: now },
          updatedAt: { timestampValue: now },
        },
      };
      const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/centralStaff`;
      // Tenta criar; se já existir, atualiza.
      let resp = await fetch(`${base}?documentId=${encodeURIComponent(email)}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${actor.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(fields),
      });
      if (resp.status === 409) {
        resp = await fetch(`${base}/${encodeURIComponent(email)}?updateMask.fieldPaths=area&updateMask.fieldPaths=active&updateMask.fieldPaths=grantedBy&updateMask.fieldPaths=updatedAt`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${actor.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fields: {
              area: { stringValue: area },
              active: { booleanValue: true },
              grantedBy: { stringValue: actor.email },
              updatedAt: { timestampValue: now },
            },
          }),
        });
      }
      results.push({ email, area, ok: resp.ok });
    }
    res.json({ ok: results.every((r) => r.ok), staff: results });
  });

  // --- Painel do Usuário: Visão consolidada de categorias, planos, pagamentos e VIP ---
  // Retorna estritamente os registros do usuário autenticado (uid do token JWT Firebase).
  router.get('/profile/overview', requireSignedInUser, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.signedInUser;
    if (!actor) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }

    const uidEncoded = encodeURIComponent(actor.uid);
    const supabaseCfg = supabaseConfig();
    const supabaseConnected = Boolean(supabaseCfg);

    const productMetaById = new Map<
      string,
      { name: string; accessType?: string; durationDays?: number | null }
    >();
    let orderRows: Record<string, unknown>[] = [];
    let subscriptionRows: Record<string, unknown>[] = [];
    let supabaseVipRow: Record<string, unknown> | null = null;
    let manualRows: Record<string, unknown>[] = [];

    if (supabaseConnected) {
      // Produtos (tenta colunas opcionais de duração/tipo; cai para o básico se não existirem)
      let prodRes = await supabaseRest(
        'products?select=id,area,name,billing_type,access_type,duration_days&limit=100',
        'GET'
      );
      if (!prodRes.ok) {
        prodRes = await supabaseRest(
          'products?select=id,area,name,billing_type&limit=100',
          'GET'
        );
      }
      if (prodRes.ok && Array.isArray(prodRes.data)) {
        for (const r of prodRes.data as Record<string, unknown>[]) {
          productMetaById.set(String(r.id), {
            name: String(r.name || ''),
            accessType: r.access_type ? String(r.access_type) : undefined,
            durationDays:
              typeof r.duration_days === 'number' && Number.isFinite(r.duration_days)
                ? r.duration_days
                : null,
          });
        }
      }

      // Pedidos do próprio usuário (uid ou e-mail verificado: compra deslogado conta)
      const ordersOwnerFilter =
        actor.emailVerified && actor.email
          ? `or=(user_id.eq.${uidEncoded},customer_email.eq.${encodeURIComponent(actor.email.toLowerCase())})`
          : `user_id=eq.${uidEncoded}`;
      let ordRes = await supabaseRest(
        `orders?select=id,product_id,area,billing_type,installment_count,amount,status,invoice_url,created_at,paid_at,access_type,expires_at&${ordersOwnerFilter}&order=created_at.desc&limit=50`,
        'GET'
      );
      if (!ordRes.ok) {
        ordRes = await supabaseRest(
          `orders?select=id,product_id,area,billing_type,amount,status,invoice_url,created_at,paid_at,access_type,expires_at&${ordersOwnerFilter}&order=created_at.desc&limit=50`,
          'GET'
        );
      }
      if (!ordRes.ok) {
        ordRes = await supabaseRest(
          `orders?select=id,product_id,area,billing_type,amount,status,invoice_url,created_at,paid_at&${ordersOwnerFilter}&order=created_at.desc&limit=50`,
          'GET'
        );
      }
      if (!ordRes.ok) {
        ordRes = await supabaseRest(
          `orders?select=id,product_id,area,billing_type,amount,status,created_at,paid_at&${ordersOwnerFilter}&order=created_at.desc&limit=50`,
          'GET'
        );
      }
      if (ordRes.ok && Array.isArray(ordRes.data)) {
        orderRows = ordRes.data as Record<string, unknown>[];
      }

      // Assinaturas do próprio usuário (tabela opcional)
      const subRes = await supabaseRest(
        `subscriptions?select=id,product_id,area,product_name,amount,billing_type,status,started_at,expires_at,canceled_at,created_at&user_id=eq.${uidEncoded}&order=created_at.desc&limit=50`,
        'GET'
      );
      if (subRes.ok && Array.isArray(subRes.data)) {
        subscriptionRows = subRes.data as Record<string, unknown>[];
      }

      // Registro VIP no Supabase (tabela opcional)
      const [vipRes, manRes] = await Promise.all([
        supabaseRest(
          `user_vip_access?select=user_id,active,all_areas,areas,granted_by,note,expires_at,created_at,updated_at&user_id=eq.${uidEncoded}&limit=1`,
          'GET'
        ),
        supabaseRest(
          `category_manual_access?select=id,category,grant_type,reason,granted_by_name,granted_by_email,active,granted_at,expires_at&user_id=eq.${uidEncoded}&order=granted_at.desc&limit=30`,
          'GET'
        ),
      ]);
      if (vipRes.ok && Array.isArray(vipRes.data) && vipRes.data.length > 0) {
        supabaseVipRow = vipRes.data[0] as Record<string, unknown>;
      }
      if (manRes.ok && Array.isArray(manRes.data)) {
        manualRows = manRes.data as Record<string, unknown>[];
      }
    }

    // Lê também vipAccess/{uid} e centralMemberships/{uid} do Firestore com o token do usuário
    let firestoreVipRecord: VipAccessRecord | null = null;
    const membershipFlags: Partial<Record<AreaKey, boolean>> = {};

    if (firebaseProjectId) {
      const dbPath = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseProjectId
      )}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents`;

      const [vipDocResp, memberDocResp] = await Promise.all([
        fetch(`${dbPath}/vipAccess/${uidEncoded}`, {
          headers: { Authorization: `Bearer ${actor.token}` },
        }).catch(() => null),
        fetch(`${dbPath}/centralMemberships/${uidEncoded}`, {
          headers: { Authorization: `Bearer ${actor.token}` },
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
            note?: { stringValue?: string };
            expiresAt?: { stringValue?: string; nullValue?: unknown };
            createdAt?: { timestampValue?: string; integerValue?: string };
            updatedAt?: { timestampValue?: string; integerValue?: string };
          };
        } | null;

        if (vipJson?.fields) {
          const f = vipJson.fields;
          const areaValues = (f.areas?.arrayValue?.values || [])
            .map((v) => v.stringValue)
            .filter((a): a is AreaKey => isArea(a));
          firestoreVipRecord = {
            uid: String(f.uid?.stringValue || actor.uid),
            active: Boolean(f.active?.booleanValue),
            allAreas: Boolean(f.allAreas?.booleanValue),
            areas: areaValues,
            grantedBy: String(f.grantedBy?.stringValue || ''),
            note: f.note?.stringValue ? String(f.note.stringValue) : undefined,
            expiresAt: f.expiresAt?.stringValue ? String(f.expiresAt.stringValue) : null,
            grantedAtMs: parseFirestoreTimestamp(f.createdAt),
            updatedAtMs: parseFirestoreTimestamp(f.updatedAt),
          };
        }
      }

      if (memberDocResp && memberDocResp.ok) {
        const memJson = (await memberDocResp.json().catch(() => null)) as {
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

    let resolvedVipRecord: VipAccessRecord | null = firestoreVipRecord;
    if (supabaseVipRow) {
      const sbUpdatedMs = supabaseVipRow.updated_at
        ? Date.parse(String(supabaseVipRow.updated_at))
        : 0;
      const fsUpdatedMs = firestoreVipRecord?.updatedAtMs || 0;
      if (!resolvedVipRecord || sbUpdatedMs >= fsUpdatedMs) {
        const sbAreas = Array.isArray(supabaseVipRow.areas)
          ? supabaseVipRow.areas.map((a) => String(a)).filter((a): a is AreaKey => isArea(a))
          : [];
        resolvedVipRecord = {
          uid: String(supabaseVipRow.user_id || actor.uid),
          active: Boolean(supabaseVipRow.active),
          allAreas: Boolean(supabaseVipRow.all_areas),
          areas: sbAreas,
          grantedBy: String(supabaseVipRow.granted_by || ''),
          note: supabaseVipRow.note ? String(supabaseVipRow.note) : undefined,
          expiresAt: supabaseVipRow.expires_at ? String(supabaseVipRow.expires_at) : null,
          grantedAtMs: supabaseVipRow.created_at
            ? Date.parse(String(supabaseVipRow.created_at)) || undefined
            : undefined,
          updatedAtMs: sbUpdatedMs || undefined,
        };
      }
    }

    const nowMs = Date.now();
    const classifiedPayments: ClassifiedPaymentRecord[] = [];

    for (const row of subscriptionRows) {
      const prodMeta = row.product_id ? productMetaById.get(String(row.product_id)) : undefined;
      classifiedPayments.push(
        classifyOrderOrSubscription(
          {
            id: `sub-${String(row.id)}`,
            area: row.area ? String(row.area) : null,
            productName: row.product_name
              ? String(row.product_name)
              : prodMeta?.name || null,
            billingType: row.billing_type ? String(row.billing_type) : 'SUBSCRIPTION',
            accessType: 'subscription',
            status: row.status ? String(row.status) : 'ACTIVE',
            amount: row.amount !== undefined && row.amount !== null ? Number(row.amount) : null,
            createdAt: row.started_at
              ? String(row.started_at)
              : row.created_at
                ? String(row.created_at)
                : null,
            paidAt: row.started_at
              ? String(row.started_at)
              : row.created_at
                ? String(row.created_at)
                : null,
            expiresAt: row.expires_at ? String(row.expires_at) : null,
            source: 'supabase_subscription',
          },
          nowMs
        )
      );
    }

    for (const row of orderRows) {
      const prodMeta = row.product_id ? productMetaById.get(String(row.product_id)) : undefined;
      let computedExpiresAt = row.expires_at ? String(row.expires_at) : null;
      if (!computedExpiresAt && prodMeta?.durationDays && prodMeta.durationDays > 0) {
        const anchor = row.paid_at
          ? Date.parse(String(row.paid_at))
          : row.created_at
            ? Date.parse(String(row.created_at))
            : Number.NaN;
        if (!Number.isNaN(anchor)) {
          computedExpiresAt = new Date(
            anchor + prodMeta.durationDays * 24 * 60 * 60 * 1000
          ).toISOString();
        }
      }

      classifiedPayments.push(
        classifyOrderOrSubscription(
          {
            id: String(row.id),
            area: row.area ? String(row.area) : null,
            productName: prodMeta?.name || null,
            billingType: row.billing_type ? String(row.billing_type) : null,
            accessType: row.access_type
              ? String(row.access_type)
              : prodMeta?.accessType || null,
            installmentCount:
              typeof row.installment_count === 'number' ? row.installment_count : null,
            status: row.status ? String(row.status) : null,
            amount: row.amount !== undefined && row.amount !== null ? Number(row.amount) : null,
            createdAt: row.created_at ? String(row.created_at) : null,
            paidAt: row.paid_at ? String(row.paid_at) : null,
            expiresAt: computedExpiresAt,
            invoiceUrl: row.invoice_url ? String(row.invoice_url) : null,
            source: 'supabase_order',
          },
          nowMs
        )
      );
    }

    const vipEval = resolveEffectiveVipStatus({
      adminVipRecord: resolvedVipRecord,
      payments: classifiedPayments,
      nowMs,
    });

    const manualAccesses: ManualAccessInput[] = manualRows
      .filter((r) => isArea(r.category))
      .map((r) => ({
        category: r.category as AreaKey,
        active: Boolean(r.active),
        expiresAt: r.expires_at ? String(r.expires_at) : null,
        grantType: (r.grant_type ? String(r.grant_type) : 'cortesia') as ManualGrantReasonKey,
        reason: r.reason ? String(r.reason) : undefined,
        grantedByName: r.granted_by_name ? String(r.granted_by_name) : undefined,
        grantedByEmail: r.granted_by_email ? String(r.granted_by_email) : undefined,
        grantedAt: r.granted_at ? String(r.granted_at) : undefined,
      }));

    const categories = buildUserCategoriesSummary({
      payments: classifiedPayments,
      vip: vipEval,
      membershipFlags,
      manualAccesses,
      nowMs,
    });

    const plansAndPayments: UserPlanPaymentItem[] = [...classifiedPayments];
    for (const r of manualRows) {
      if (!isArea(r.category)) continue;
      const area = r.category as AreaKey;
      const evalMan = evaluateManualAccess(
        {
          active: Boolean(r.active),
          expiresAt: r.expires_at ? String(r.expires_at) : null,
        },
        nowMs
      );
      if (!r.active && evalMan.status === 'Revogado') continue;
      const grantTypeKey = (r.grant_type ? String(r.grant_type) : 'cortesia') as ManualGrantReasonKey;
      const grantLabel = MANUAL_GRANT_LABELS[grantTypeKey] || 'Cortesia';
      plansAndPayments.push({
        id: `manual-${String(r.id)}`,
        serviceName: `Liberação Manual (${grantLabel}) — ${AREA_LABELS[area]}`,
        area,
        areaLabel: AREA_LABELS[area],
        amountPaid: null,
        currency: 'BRL',
        purchasedAt: r.granted_at ? String(r.granted_at) : null,
        expiresAt: evalMan.expiresAt,
        accessStatus: evalMan.isActive ? 'Ativo' : 'Expirado',
        accessType: 'Acesso Manual',
        billingMethod: 'MANUAL_GRANT',
        invoiceUrl: null,
        source: 'manual_grant',
      });
    }

    if (resolvedVipRecord && (vipEval.isVip || vipEval.status === 'Expirado')) {
      const areaLabel =
        resolvedVipRecord.allAreas || vipEval.coveredAreas.length >= 3
          ? 'Todas as categorias (Central Fitness)'
          : vipEval.coveredAreas.map((a) => AREA_LABELS[a]).join(', ') || 'Central Fitness';
      plansAndPayments.unshift({
        id: `vip-${actor.uid}`,
        serviceName: `Acesso VIP — ${areaLabel}`,
        area:
          !resolvedVipRecord.allAreas && vipEval.coveredAreas.length === 1
            ? vipEval.coveredAreas[0]
            : 'geral',
        areaLabel,
        amountPaid: null,
        currency: 'BRL',
        purchasedAt: resolvedVipRecord.grantedAtMs
          ? new Date(resolvedVipRecord.grantedAtMs).toISOString()
          : null,
        expiresAt: vipEval.expiresAt,
        accessStatus: vipEval.isVip ? 'VIP' : 'Expirado',
        accessType: 'Acesso VIP',
        billingMethod: 'ADMIN_VIP',
        invoiceUrl: null,
        source: 'vip_grant',
      });
    }

    res.json({
      uid: actor.uid,
      isVip: vipEval.isVip,
      vipStatus: vipEval.status,
      vipRecord: resolvedVipRecord,
      categories,
      plansAndPayments,
      syncedAt: new Date().toISOString(),
      supabaseConnected,
    });
  });

  // --- Admin: Gerenciamento VIP sincronizado no Supabase ---
  router.get('/admin/vip', requireAdmin, async (_req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const result = await supabaseRest(
      'user_vip_access?select=user_id,active,all_areas,areas,granted_by,note,expires_at,created_at,updated_at&order=updated_at.desc&limit=100',
      'GET'
    );
    if (!result.ok || !Array.isArray(result.data)) {
      res.json({ vips: [], supabaseTableReady: false });
      return;
    }
    res.json({ vips: result.data, supabaseTableReady: true });
  });

  const adminVipSchema = z.object({
    uid: z.string().regex(/^[a-zA-Z0-9_-]{3,128}$/),
    active: z.boolean(),
    allAreas: z.boolean(),
    areas: z.array(z.enum(['treinamento', 'nutricao', 'marketing'])).max(3),
    note: z.string().max(240).optional().nullable(),
    expiresAt: z.string().max(40).optional().nullable(),
  });

  router.post('/admin/vip', requireAdmin, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.adminUser;
    if (!actor) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }
    const parsed = adminVipSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados inválidos para configuração VIP.' });
      return;
    }

    const payload = {
      user_id: parsed.data.uid,
      active: parsed.data.active,
      all_areas: parsed.data.allAreas,
      areas: parsed.data.allAreas
        ? ['treinamento', 'nutricao', 'marketing']
        : parsed.data.areas,
      granted_by: actor.email,
      note: parsed.data.note?.trim() || null,
      expires_at: parsed.data.expiresAt?.trim() || null,
      updated_at: new Date().toISOString(),
    };

    const result = await supabaseRest('user_vip_access?on_conflict=user_id', 'POST', payload, {
      Prefer: 'resolution=merge-duplicates,return=representation',
    });

    res.json({
      ok: true,
      supabaseSynced: result.ok,
    });
  });

  // --- Sincronização do usuário autenticado no diretório Supabase (platform_users) ---
  const userSyncSchema = z.object({
    displayName: z.string().min(1).max(80).optional(),
    photoURL: z.string().max(500).nullable().optional(),
  });

  router.post('/users/sync', requireSignedInUser, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.signedInUser;
    if (!actor) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }
    const parsed = userSyncSchema.safeParse(req.body || {});
    const cleanName = (
      parsed.success && parsed.data.displayName
        ? parsed.data.displayName
        : actor.email.split('@')[0] || 'Membro NEXUSFIT'
    )
      .trim()
      .slice(0, 80);

    const payload: Record<string, unknown> = {
      uid: actor.uid,
      email: actor.email || `${actor.uid}@nexusfit.user`,
      display_name: cleanName,
      updated_at: new Date().toISOString(),
    };
    if (parsed.success && parsed.data.photoURL !== undefined) {
      payload.photo_url = parsed.data.photoURL ? parsed.data.photoURL.slice(0, 500) : null;
    }

    const result = await supabaseRest('platform_users?on_conflict=uid', 'POST', payload, {
      Prefer: 'resolution=merge-duplicates,return=representation',
    });

    res.json({
      ok: true,
      supabaseSynced: result.ok,
    });
  });

  // --- Busca de usuários cadastrados (Supabase + fallback Firestore) para envio personalizado ---
  router.get('/central/users', requireVerifiedUser, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.verifiedUser;
    if (!actor) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }
    if (!actor.isAdmin && actor.leadArea === null) {
      res.status(403).json({ error: 'Acesso restrito aos responsáveis técnicos e administrador.' });
      return;
    }

    const rawQ = String(req.query.q || '').trim().slice(0, 80);
    const safeQ = rawQ.replace(/[,()*%\\]/g, '').trim();
    const directoryMap = new Map<string, NexusUserDirectoryEntry>();
    let supabaseTableReady = false;

    if (supabaseConfig()) {
      const filter = safeQ
        ? `&or=(display_name.ilike.*${encodeURIComponent(safeQ)}*,email.ilike.*${encodeURIComponent(safeQ)}*)`
        : '';
      const sbRes = await supabaseRest(
        `platform_users?select=uid,email,display_name,photo_url,role&order=display_name.asc&limit=100${filter}`,
        'GET'
      );
      if (sbRes.ok && Array.isArray(sbRes.data)) {
        supabaseTableReady = true;
        for (const row of sbRes.data as Record<string, unknown>[]) {
          const uid = String(row.uid || '').trim();
          if (!uid) continue;
          directoryMap.set(uid, {
            uid,
            email: String(row.email || ''),
            displayName: String(row.display_name || 'Usuário NEXUSFIT'),
            photoURL: row.photo_url ? String(row.photo_url) : undefined,
            role: row.role === 'admin' ? 'admin' : 'member',
          });
        }
      }
    }

    // Mescla membros da Central Fitness no Firestore (enriquece flags de área e inclui cadastrados)
    if (firebaseProjectId) {
      const dbPath = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        firebaseProjectId
      )}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents`;

      const requests: Array<Promise<globalThis.Response | null>> = [
        fetch(`${dbPath}/centralMemberships?pageSize=120`, {
          headers: { Authorization: `Bearer ${actor.token}` },
        }).catch(() => null),
      ];
      if (actor.isAdmin) {
        requests.push(
          fetch(`${dbPath}/users?pageSize=120`, {
            headers: { Authorization: `Bearer ${actor.token}` },
          }).catch(() => null)
        );
      }

      const [memResp, usersResp] = await Promise.all(requests);
      if (memResp && memResp.ok) {
        const memJson = (await memResp.json().catch(() => null)) as {
          documents?: Array<{
            name?: string;
            fields?: Record<string, { stringValue?: string; booleanValue?: boolean }>;
          }>;
        } | null;
        for (const docItem of memJson?.documents || []) {
          const f = docItem.fields;
          if (!f) continue;
          const uid = String(f.uid?.stringValue || docItem.name?.split('/').pop() || '').trim();
          if (!uid) continue;
          const existing = directoryMap.get(uid);
          directoryMap.set(uid, {
            uid,
            email: existing?.email || String(f.email?.stringValue || ''),
            displayName: existing?.displayName || String(f.displayName?.stringValue || 'Aluno NEXUSFIT'),
            photoURL: existing?.photoURL || (f.photoURL?.stringValue ? String(f.photoURL.stringValue) : undefined),
            role: existing?.role || 'member',
            treinamentoEnabled: Boolean(f.treinamentoEnabled?.booleanValue),
            nutricaoEnabled: Boolean(f.nutricaoEnabled?.booleanValue),
            marketingEnabled: Boolean(f.marketingEnabled?.booleanValue),
          });
        }
      }

      if (usersResp && usersResp.ok) {
        const usersJson = (await usersResp.json().catch(() => null)) as {
          documents?: Array<{
            name?: string;
            fields?: Record<string, { stringValue?: string }>;
          }>;
        } | null;
        for (const docItem of usersJson?.documents || []) {
          const f = docItem.fields;
          if (!f) continue;
          const uid = String(f.uid?.stringValue || docItem.name?.split('/').pop() || '').trim();
          if (!uid) continue;
          const existing = directoryMap.get(uid);
          directoryMap.set(uid, {
            uid,
            email: existing?.email || String(f.email?.stringValue || ''),
            displayName: existing?.displayName || String(f.displayName?.stringValue || 'Membro NEXUSFIT'),
            photoURL: existing?.photoURL || (f.photoURL?.stringValue ? String(f.photoURL.stringValue) : undefined),
            role: f.role?.stringValue === 'admin' ? 'admin' : existing?.role || 'member',
            treinamentoEnabled: existing?.treinamentoEnabled,
            nutricaoEnabled: existing?.nutricaoEnabled,
            marketingEnabled: existing?.marketingEnabled,
          });
        }
      }
    }

    const merged = filterUsersByQuery(Array.from(directoryMap.values()), rawQ).sort((a, b) =>
      a.displayName.localeCompare(b.displayName, 'pt-BR')
    );

    res.json({
      users: merged,
      supabaseTableReady,
    });
  });

  // --- Selos VIP públicos para exibição na Comunidade (sem exposição de PII) ---
  router.get('/community/vip-uids', async (req, res) => {
    res.setHeader('Cache-Control', 'private, max-age=30');
    const raw = String(req.query.uids || '');
    const uids = deduplicateRecipientUids(raw.split(',')).slice(0, 60);
    if (uids.length === 0 || !supabaseConfig()) {
      res.json({ vipUids: [] });
      return;
    }

    const inList = uids.map((u) => `"${u}"`).join(',');
    const [vipRowsRes, vipOrderRowsRes] = await Promise.all([
      supabaseRest(
        `user_vip_access?select=user_id,active,all_areas,areas,expires_at&user_id=in.(${encodeURIComponent(inList)})`,
        'GET'
      ),
      supabaseRest(
        `orders?select=user_id,area,status,expires_at&area=eq.vip&user_id=in.(${encodeURIComponent(inList)})`,
        'GET'
      ),
    ]);

    const nowMs = Date.now();
    const vipSet = new Set<string>();

    if (vipRowsRes.ok && Array.isArray(vipRowsRes.data)) {
      for (const row of vipRowsRes.data as Record<string, unknown>[]) {
        const uid = String(row.user_id || '').trim();
        if (!uid) continue;
        const evalRes = evaluateVipStatus(
          {
            active: Boolean(row.active),
            allAreas: Boolean(row.all_areas),
            areas: Array.isArray(row.areas) ? row.areas.map(String) : [],
            expiresAt: row.expires_at ? String(row.expires_at) : null,
          },
          nowMs
        );
        if (evalRes.isVip) vipSet.add(uid);
      }
    }

    if (vipOrderRowsRes.ok && Array.isArray(vipOrderRowsRes.data)) {
      for (const row of vipOrderRowsRes.data as Record<string, unknown>[]) {
        const uid = String(row.user_id || '').trim();
        if (!uid) continue;
        const classified = classifyOrderOrSubscription(
          {
            id: uid,
            area: 'vip',
            status: row.status ? String(row.status) : null,
            expiresAt: row.expires_at ? String(row.expires_at) : null,
          },
          nowMs
        );
        if (classified.accessStatus === 'VIP' || classified.accessStatus === 'Ativo') {
          vipSet.add(uid);
        }
      }
    }

    res.json({ vipUids: [...vipSet] });
  });

  // --- Entregas personalizadas no Supabase (Treinamento e Nutrição; Digital Fitness permanece global) ---
  function isDeliveryArea(value: unknown): value is 'treinamento' | 'nutricao' {
    return value === 'treinamento' || value === 'nutricao';
  }

  async function fetchPlatformNamesByUids(
    uids: string[]
  ): Promise<Map<string, { displayName: string; email: string }>> {
    const out = new Map<string, { displayName: string; email: string }>();
    const cleanUids = Array.from(
      new Set(uids.filter((u) => /^[a-zA-Z0-9_-]{2,128}$/.test(u)))
    ).slice(0, 120);
    if (cleanUids.length === 0 || !supabaseConfig()) return out;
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

  function mapTrainingDelivery(
    row: Record<string, unknown>,
    namesByUid?: Map<string, { displayName: string; email: string }>
  ) {
    const sentAtMs = row.sent_at ? Date.parse(String(row.sent_at)) || Date.now() : Date.now();
    const updatedAtMs = row.updated_at ? Date.parse(String(row.updated_at)) || sentAtMs : sentAtMs;
    const recipientUid = String(row.recipient_uid || '');
    const senderUid = String(row.sender_uid || '');
    const recProfile = namesByUid?.get(recipientUid);
    const sndProfile = namesByUid?.get(senderUid);

    const studentName = pickBestPersonDisplayName({
      storedName: row.recipient_name ? String(row.recipient_name) : '',
      profileName: recProfile?.displayName,
      associatedEmail: row.recipient_email
        ? String(row.recipient_email)
        : recProfile?.email,
      fallback: 'Aluno NEXUSFIT',
    });
    const senderName = pickBestPersonDisplayName({
      storedName: row.sender_name ? String(row.sender_name) : '',
      profileName: sndProfile?.displayName,
      associatedEmail: row.sender_email
        ? String(row.sender_email)
        : sndProfile?.email || CENTRAL_AREA_LEADS.treinamento,
      fallback: 'Treinador NEXUSFIT',
    });

    return {
      id: String(row.id),
      studentUid: recipientUid,
      studentName,
      title: String(row.title || ''),
      objective: String(row.objective || ''),
      splitLabel: String(row.split_label || ''),
      weeklyFrequency: String(row.weekly_frequency || ''),
      exercisesText: String(row.exercises_text || ''),
      professionalNotes: row.professional_notes ? String(row.professional_notes) : undefined,
      status: row.status === 'archived' ? 'archived' : 'active',
      authorId: senderUid,
      senderName,
      sentAtMs,
      createdAtMs: sentAtMs,
      updatedAtMs,
      source: 'supabase',
    };
  }

  function mapNutritionDelivery(
    row: Record<string, unknown>,
    namesByUid?: Map<string, { displayName: string; email: string }>
  ) {
    const sentAtMs = row.sent_at ? Date.parse(String(row.sent_at)) || Date.now() : Date.now();
    const updatedAtMs = row.updated_at ? Date.parse(String(row.updated_at)) || sentAtMs : sentAtMs;
    const recipientUid = String(row.recipient_uid || '');
    const senderUid = String(row.sender_uid || '');
    const recProfile = namesByUid?.get(recipientUid);
    const sndProfile = namesByUid?.get(senderUid);

    const studentName = pickBestPersonDisplayName({
      storedName: row.recipient_name ? String(row.recipient_name) : '',
      profileName: recProfile?.displayName,
      associatedEmail: row.recipient_email
        ? String(row.recipient_email)
        : recProfile?.email,
      fallback: 'Aluno NEXUSFIT',
    });
    const senderName = pickBestPersonDisplayName({
      storedName: row.sender_name ? String(row.sender_name) : '',
      profileName: sndProfile?.displayName,
      associatedEmail: row.sender_email
        ? String(row.sender_email)
        : sndProfile?.email || CENTRAL_AREA_LEADS.nutricao,
      fallback: 'Nutricionista NEXUSFIT',
    });

    return {
      id: String(row.id),
      studentUid: recipientUid,
      studentName,
      contentType:
        row.content_type === 'orientacao' || row.content_type === 'material'
          ? row.content_type
          : 'plano_alimentar',
      title: String(row.title || ''),
      caloriesTarget: Number(row.calories_target || 0),
      proteinGrams: Number(row.protein_grams || 0),
      carbsGrams: Number(row.carbs_grams || 0),
      fatsGrams: Number(row.fats_grams || 0),
      hydrationLiters: Number(row.hydration_liters || 3),
      mealsText: String(row.meals_text || ''),
      guidelinesText: row.guidelines_text ? String(row.guidelines_text) : undefined,
      supplementsText: row.supplements_text ? String(row.supplements_text) : undefined,
      professionalNotes: row.professional_notes ? String(row.professional_notes) : undefined,
      status: row.status === 'archived' ? 'archived' : 'active',
      authorId: senderUid,
      senderName,
      sentAtMs,
      createdAtMs: sentAtMs,
      updatedAtMs,
      source: 'supabase',
    };
  }

  router.get('/central/:area/deliveries', requireVerifiedUser, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.verifiedUser;
    const area = req.params.area;
    if (!actor) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }
    if (!isDeliveryArea(area)) {
      res.status(400).json({ error: 'Área sem envio individual.' });
      return;
    }
    if (!supabaseConfig()) {
      res.json({ deliveries: [], supabaseTableReady: false });
      return;
    }

    const isAreaStaff = actor.isAdmin || actor.leadArea === area;
    const requestedRecipient = String(req.query.recipientUid || '').trim();
    const table = area === 'treinamento' ? 'training_deliveries' : 'nutrition_deliveries';

    // Alunos só podem ler os registros destinados estritamente ao próprio UID.
    const recipientUid = isAreaStaff
      ? /^[a-zA-Z0-9_-]{2,128}$/.test(requestedRecipient)
        ? requestedRecipient
        : ''
      : actor.uid;

    const filter = recipientUid
      ? `&recipient_uid=eq.${encodeURIComponent(recipientUid)}`
      : '';
    const result = await supabaseRest(
      `${table}?select=*&order=updated_at.desc&limit=100${filter}`,
      'GET'
    );
    if (!result.ok || !Array.isArray(result.data)) {
      res.json({ deliveries: [], supabaseTableReady: false });
      return;
    }

    const rawRows = result.data as Record<string, unknown>[];
    const uidPool: string[] = [];
    for (const row of rawRows) {
      if (row.sender_uid) uidPool.push(String(row.sender_uid));
      if (row.recipient_uid) uidPool.push(String(row.recipient_uid));
    }
    const namesByUid = await fetchPlatformNamesByUids(uidPool);

    const deliveries = rawRows.map((row) =>
      area === 'treinamento'
        ? mapTrainingDelivery(row, namesByUid)
        : mapNutritionDelivery(row, namesByUid)
    );
    res.json({ deliveries, supabaseTableReady: true });
  });

  const trainingDeliverySchema = z.object({
    recipientUids: z.array(z.string().regex(/^[a-zA-Z0-9_-]{2,128}$/)).min(1).max(100),
    recipientsMeta: z
      .record(
        z.string(),
        z.object({
          name: z.string().max(80).optional(),
          email: z.string().max(254).optional(),
        })
      )
      .optional(),
    senderName: z.string().max(80).optional(),
    title: z.string().min(2).max(140),
    objective: z.string().min(2).max(160),
    splitLabel: z.string().min(1).max(60),
    weeklyFrequency: z.string().min(1).max(40),
    exercisesText: z.string().min(5).max(6000),
    professionalNotes: z.string().max(2000).optional(),
  });

  const nutritionDeliverySchema = z.object({
    recipientUids: z.array(z.string().regex(/^[a-zA-Z0-9_-]{2,128}$/)).min(1).max(100),
    recipientsMeta: z
      .record(
        z.string(),
        z.object({
          name: z.string().max(80).optional(),
          email: z.string().max(254).optional(),
        })
      )
      .optional(),
    senderName: z.string().max(80).optional(),
    contentType: z.enum(['plano_alimentar', 'orientacao', 'material']).default('plano_alimentar'),
    title: z.string().min(2).max(140),
    caloriesTarget: z.number().int().min(0).max(12000).default(2000),
    proteinGrams: z.number().int().min(0).max(800).default(150),
    carbsGrams: z.number().int().min(0).max(1500).default(200),
    fatsGrams: z.number().int().min(0).max(400).default(60),
    hydrationLiters: z.number().min(0).max(15).default(3),
    mealsText: z.string().min(5).max(6000),
    guidelinesText: z.string().max(3000).optional(),
    supplementsText: z.string().max(2000).optional(),
    professionalNotes: z.string().max(2000).optional(),
  });

  router.post('/central/:area/deliveries', requireVerifiedUser, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.verifiedUser;
    const area = req.params.area;
    if (!actor) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }
    if (!isDeliveryArea(area)) {
      res.status(400).json({ error: 'Área inválida para envio individual.' });
      return;
    }
    if (!actor.isAdmin && actor.leadArea !== area) {
      res.status(403).json({ error: 'Apenas o responsável técnico ou administrador pode enviar conteúdos desta área.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const cfg = supabaseConfig();
    if (!cfg) {
      res.json({ ok: true, supabaseTableReady: false, deliveries: [] });
      return;
    }

    if (area === 'treinamento') {
      const parsed = trainingDeliverySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Confira título, objetivo, prescrição e destinatários.' });
        return;
      }
      const uniqueUids = deduplicateRecipientUids(parsed.data.recipientUids);
      const namesByUid = await fetchPlatformNamesByUids([actor.uid, ...uniqueUids]);
      const senderProfile = namesByUid.get(actor.uid);
      const senderName = pickBestPersonDisplayName({
        storedName: parsed.data.senderName,
        profileName: actor.name || senderProfile?.displayName,
        associatedEmail: actor.email,
        fallback: 'Treinador NEXUSFIT',
      }).slice(0, 80);

      const rows = uniqueUids.map((uid) => {
        const meta = parsed.data.recipientsMeta?.[uid];
        const recProfile = namesByUid.get(uid);
        const recName = pickBestPersonDisplayName({
          storedName: meta?.name,
          profileName: recProfile?.displayName,
          associatedEmail: meta?.email || recProfile?.email,
          fallback: 'Aluno NEXUSFIT',
        }).slice(0, 80);
        return {
          sender_uid: actor.uid,
          sender_email: actor.email,
          sender_name: senderName,
          recipient_uid: uid,
          recipient_email: (meta?.email || recProfile?.email || '').trim().slice(0, 254),
          recipient_name: recName,
          title: parsed.data.title.trim(),
          objective: parsed.data.objective.trim(),
          split_label: parsed.data.splitLabel.trim(),
          weekly_frequency: parsed.data.weeklyFrequency.trim(),
          exercises_text: parsed.data.exercisesText.trim(),
          professional_notes: parsed.data.professionalNotes?.trim() || null,
          status: 'active',
          sent_at: nowIso,
          updated_at: nowIso,
        };
      });

      const inserted = await supabaseRest('training_deliveries', 'POST', rows);
      if (!inserted.ok || !Array.isArray(inserted.data)) {
        res.json({ ok: true, supabaseTableReady: false, deliveries: [] });
        return;
      }

      // Emite notificação individual automática para os destinatários da ficha de treino
      const notifRows = uniqueUids.map((uid) => {
        const meta = parsed.data.recipientsMeta?.[uid];
        const recProfile = namesByUid.get(uid);
        const recName = pickBestPersonDisplayName({
          storedName: meta?.name,
          profileName: recProfile?.displayName,
          associatedEmail: meta?.email || recProfile?.email,
          fallback: 'Aluno NEXUSFIT',
        }).slice(0, 80);
        return {
          scope: 'private',
          category: 'treinamento',
          recipient_uid: uid,
          recipient_email: (meta?.email || recProfile?.email || '').trim().slice(0, 254) || null,
          recipient_name: recName,
          title: `Nova ficha de treino: ${parsed.data.title.trim().slice(0, 90)}`,
          message: `${senderName} enviou uma ficha de treino personalizada (${parsed.data.splitLabel.trim()}) para você.`,
          link_route: CENTRAL_AREA_ROUTES.treinamento,
          link_label: 'Ver Ficha de Treino',
          sender_uid: actor.uid,
          sender_email: actor.email,
          sender_name: senderName,
          created_at: nowIso,
        };
      });
      await supabaseRest('platform_notifications', 'POST', notifRows).catch(() => null);

      res.status(201).json({
        ok: true,
        supabaseTableReady: true,
        deliveries: (inserted.data as Record<string, unknown>[]).map((r) =>
          mapTrainingDelivery(r, namesByUid)
        ),
      });
      return;
    }

    const parsed = nutritionDeliverySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Confira título, conteúdo nutricional e destinatários.' });
      return;
    }
    const uniqueUids = deduplicateRecipientUids(parsed.data.recipientUids);
    const namesByUid = await fetchPlatformNamesByUids([actor.uid, ...uniqueUids]);
    const senderProfile = namesByUid.get(actor.uid);
    const senderName = pickBestPersonDisplayName({
      storedName: parsed.data.senderName,
      profileName: actor.name || senderProfile?.displayName,
      associatedEmail: actor.email,
      fallback: 'Nutricionista NEXUSFIT',
    }).slice(0, 80);

    const rows = uniqueUids.map((uid) => {
      const meta = parsed.data.recipientsMeta?.[uid];
      const recProfile = namesByUid.get(uid);
      const recName = pickBestPersonDisplayName({
        storedName: meta?.name,
        profileName: recProfile?.displayName,
        associatedEmail: meta?.email || recProfile?.email,
        fallback: 'Aluno NEXUSFIT',
      }).slice(0, 80);
      return {
        sender_uid: actor.uid,
        sender_email: actor.email,
        sender_name: senderName,
        recipient_uid: uid,
        recipient_email: (meta?.email || recProfile?.email || '').trim().slice(0, 254),
        recipient_name: recName,
        content_type: parsed.data.contentType,
        title: parsed.data.title.trim(),
        calories_target: parsed.data.caloriesTarget,
        protein_grams: parsed.data.proteinGrams,
        carbs_grams: parsed.data.carbsGrams,
        fats_grams: parsed.data.fatsGrams,
        hydration_liters: parsed.data.hydrationLiters,
        meals_text: parsed.data.mealsText.trim(),
        guidelines_text: parsed.data.guidelinesText?.trim() || null,
        supplements_text: parsed.data.supplementsText?.trim() || null,
        professional_notes: parsed.data.professionalNotes?.trim() || null,
        status: 'active',
        sent_at: nowIso,
        updated_at: nowIso,
      };
    });

    const inserted = await supabaseRest('nutrition_deliveries', 'POST', rows);
    if (!inserted.ok || !Array.isArray(inserted.data)) {
      res.json({ ok: true, supabaseTableReady: false, deliveries: [] });
      return;
    }

    // Emite notificação individual automática para os destinatários de Nutrição
    const notifRows = uniqueUids.map((uid) => {
      const meta = parsed.data.recipientsMeta?.[uid];
      const recProfile = namesByUid.get(uid);
      const recName = pickBestPersonDisplayName({
        storedName: meta?.name,
        profileName: recProfile?.displayName,
        associatedEmail: meta?.email || recProfile?.email,
        fallback: 'Aluno NEXUSFIT',
      }).slice(0, 80);
      return {
        scope: 'private',
        category: 'nutricao',
        recipient_uid: uid,
        recipient_email: (meta?.email || recProfile?.email || '').trim().slice(0, 254) || null,
        recipient_name: recName,
        title: `Novo conteúdo nutricional: ${parsed.data.title.trim().slice(0, 86)}`,
        message: `${senderName} disponibilizou uma nova orientação/plano nutricional exclusivo para você.`,
        link_route: CENTRAL_AREA_ROUTES.nutricao,
        link_label: 'Ver Plano Nutricional',
        sender_uid: actor.uid,
        sender_email: actor.email,
        sender_name: senderName,
        created_at: nowIso,
      };
    });
    await supabaseRest('platform_notifications', 'POST', notifRows).catch(() => null);

    res.status(201).json({
      ok: true,
      supabaseTableReady: true,
      deliveries: (inserted.data as Record<string, unknown>[]).map((r) =>
        mapNutritionDelivery(r, namesByUid)
      ),
    });
  });

  const patchTrainingSchema = z.object({
    title: z.string().min(2).max(140).optional(),
    objective: z.string().min(2).max(160).optional(),
    splitLabel: z.string().min(1).max(60).optional(),
    weeklyFrequency: z.string().min(1).max(40).optional(),
    exercisesText: z.string().min(5).max(6000).optional(),
    professionalNotes: z.string().max(2000).nullable().optional(),
    status: z.enum(['active', 'archived']).optional(),
  });

  const patchNutritionSchema = z.object({
    contentType: z.enum(['plano_alimentar', 'orientacao', 'material']).optional(),
    title: z.string().min(2).max(140).optional(),
    caloriesTarget: z.number().int().min(0).max(12000).optional(),
    proteinGrams: z.number().int().min(0).max(800).optional(),
    carbsGrams: z.number().int().min(0).max(1500).optional(),
    fatsGrams: z.number().int().min(0).max(400).optional(),
    hydrationLiters: z.number().min(0).max(15).optional(),
    mealsText: z.string().min(5).max(6000).optional(),
    guidelinesText: z.string().max(3000).nullable().optional(),
    supplementsText: z.string().max(2000).nullable().optional(),
    professionalNotes: z.string().max(2000).nullable().optional(),
    status: z.enum(['active', 'archived']).optional(),
  });

  router.patch(
    '/central/:area/deliveries/:id',
    requireVerifiedUser,
    async (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const actor = req.verifiedUser;
      const area = req.params.area;
      const id = String(req.params.id || '');
      if (!actor) {
        res.status(401).json({ error: 'Sessão não autenticada.' });
        return;
      }
      if (!isDeliveryArea(area) || !/^[0-9a-f-]{36}$/i.test(id)) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      if (!actor.isAdmin && actor.leadArea !== area) {
        res.status(403).json({ error: 'Sem permissão para editar este conteúdo.' });
        return;
      }
      if (!supabaseConfig()) {
        res.status(503).json({ error: 'Supabase não configurado.' });
        return;
      }

      const nowIso = new Date().toISOString();
      if (area === 'treinamento') {
        const parsed = patchTrainingSchema.safeParse(req.body);
        if (!parsed.success || Object.keys(parsed.data).length === 0) {
          res.status(400).json({ error: 'Dados inválidos para atualização.' });
          return;
        }
        const patchBody: Record<string, unknown> = { updated_at: nowIso };
        if (parsed.data.title !== undefined) patchBody.title = parsed.data.title.trim();
        if (parsed.data.objective !== undefined) patchBody.objective = parsed.data.objective.trim();
        if (parsed.data.splitLabel !== undefined) patchBody.split_label = parsed.data.splitLabel.trim();
        if (parsed.data.weeklyFrequency !== undefined)
          patchBody.weekly_frequency = parsed.data.weeklyFrequency.trim();
        if (parsed.data.exercisesText !== undefined)
          patchBody.exercises_text = parsed.data.exercisesText.trim();
        if (parsed.data.professionalNotes !== undefined)
          patchBody.professional_notes = parsed.data.professionalNotes?.trim() || null;
        if (parsed.data.status !== undefined) patchBody.status = parsed.data.status;

        const updated = await supabaseRest(`training_deliveries?id=eq.${id}`, 'PATCH', patchBody);
        if (!updated.ok || !Array.isArray(updated.data) || updated.data.length === 0) {
          res.status(404).json({ error: 'Ficha não encontrada.' });
          return;
        }
        res.json({
          ok: true,
          delivery: mapTrainingDelivery(updated.data[0] as Record<string, unknown>),
        });
        return;
      }

      const parsed = patchNutritionSchema.safeParse(req.body);
      if (!parsed.success || Object.keys(parsed.data).length === 0) {
        res.status(400).json({ error: 'Dados inválidos para atualização.' });
        return;
      }
      const patchBody: Record<string, unknown> = { updated_at: nowIso };
      if (parsed.data.contentType !== undefined) patchBody.content_type = parsed.data.contentType;
      if (parsed.data.title !== undefined) patchBody.title = parsed.data.title.trim();
      if (parsed.data.caloriesTarget !== undefined)
        patchBody.calories_target = parsed.data.caloriesTarget;
      if (parsed.data.proteinGrams !== undefined) patchBody.protein_grams = parsed.data.proteinGrams;
      if (parsed.data.carbsGrams !== undefined) patchBody.carbs_grams = parsed.data.carbsGrams;
      if (parsed.data.fatsGrams !== undefined) patchBody.fats_grams = parsed.data.fatsGrams;
      if (parsed.data.hydrationLiters !== undefined)
        patchBody.hydration_liters = parsed.data.hydrationLiters;
      if (parsed.data.mealsText !== undefined) patchBody.meals_text = parsed.data.mealsText.trim();
      if (parsed.data.guidelinesText !== undefined)
        patchBody.guidelines_text = parsed.data.guidelinesText?.trim() || null;
      if (parsed.data.supplementsText !== undefined)
        patchBody.supplements_text = parsed.data.supplementsText?.trim() || null;
      if (parsed.data.professionalNotes !== undefined)
        patchBody.professional_notes = parsed.data.professionalNotes?.trim() || null;
      if (parsed.data.status !== undefined) patchBody.status = parsed.data.status;

      const updated = await supabaseRest(`nutrition_deliveries?id=eq.${id}`, 'PATCH', patchBody);
      if (!updated.ok || !Array.isArray(updated.data) || updated.data.length === 0) {
        res.status(404).json({ error: 'Conteúdo nutricional não encontrado.' });
        return;
      }
      res.json({
        ok: true,
        delivery: mapNutritionDelivery(updated.data[0] as Record<string, unknown>),
      });
    }
  );

  router.delete(
    '/central/:area/deliveries/:id',
    requireVerifiedUser,
    async (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const actor = req.verifiedUser;
      const area = req.params.area;
      const id = String(req.params.id || '');
      if (!actor) {
        res.status(401).json({ error: 'Sessão não autenticada.' });
        return;
      }
      if (!isDeliveryArea(area) || !/^[0-9a-f-]{36}$/i.test(id)) {
        res.status(400).json({ error: 'Identificador inválido.' });
        return;
      }
      if (!actor.isAdmin && actor.leadArea !== area) {
        res.status(403).json({ error: 'Sem permissão para excluir este conteúdo.' });
        return;
      }
      if (!supabaseConfig()) {
        res.status(503).json({ error: 'Supabase não configurado.' });
        return;
      }
      const table = area === 'treinamento' ? 'training_deliveries' : 'nutrition_deliveries';
      const deleted = await supabaseRest(`${table}?id=eq.${id}`, 'DELETE');
      if (!deleted.ok) {
        res.status(502).json({ error: 'Não foi possível excluir o conteúdo.' });
        return;
      }
      res.json({ ok: true, deleted: true });
    }
  );
}
