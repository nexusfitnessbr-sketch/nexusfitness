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
import { CENTRAL_AREA_LEADS } from '../src/utils/nexusLogic.ts';
import { getSupabaseApiConfig } from './storage.ts';

export type AreaKey = 'treinamento' | 'nutricao' | 'marketing';
export const AREAS: AreaKey[] = ['treinamento', 'nutricao', 'marketing'];
export const AREA_LABELS: Record<AreaKey, string> = {
  treinamento: 'Treinamento',
  nutricao: 'Nutrição',
  marketing: 'Digital Fitness',
};

interface AuthedLike {
  uid: string;
  email: string;
  token: string;
}

type AuthedRequest = Request & {
  verifiedUser?: AuthedLike & { isAdmin: boolean; leadArea: AreaKey | null };
  adminUser?: AuthedLike;
};

type Middleware = (req: AuthedRequest, res: Response, next: NextFunction) => void | Promise<void>;
// O roteador do Express aceita middlewares com o tipo de Request do app;
// o cast abaixo é só para o registro das rotas não conflitar com o
// AuthedRequest local deste módulo.

function supabaseConfig() {
  return getSupabaseApiConfig();
}

async function supabaseRest(
  path: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  body?: unknown
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const cfg = supabaseConfig();
  if (!cfg) return { ok: false, status: 503, data: { error: 'Supabase não configurado no servidor.' } };
  const resp = await fetch(`${cfg.url}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: cfg.serviceRoleKey,
      Authorization: `Bearer ${cfg.serviceRoleKey}`,
      'Content-Type': 'application/json',
      Prefer: method === 'POST' ? 'return=representation' : 'return=representation',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await resp.json().catch(() => null);
  return { ok: resp.ok, status: resp.status, data };
}

function isArea(value: unknown): value is AreaKey {
  return value === 'treinamento' || value === 'nutricao' || value === 'marketing';
}

function publicProduct(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    area: String(row.area),
    name: String(row.name),
    description: row.description ? String(row.description) : '',
    price: Number(row.price),
    billing_type: String(row.billing_type || 'PIX'),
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
    amount: Number(row.amount),
    status: String(row.status),
    invoice_url: row.invoice_url ? String(row.invoice_url) : null,
    created_at: String(row.created_at),
    paid_at: row.paid_at ? String(row.paid_at) : null,
  };
}

// Área que o usuário pode administrar: admin global vê tudo;
// responsável vê só a própria área.
function manageableArea(actor: NonNullable<AuthedRequest['verifiedUser']>): AreaKey | 'all' | null {
  if (actor.isAdmin) return 'all';
  return actor.leadArea;
}

export function registerPaymentRoutes(
  router: express.Router,
  opts: { requireVerifiedUser: Middleware; requireAdmin: Middleware; firebaseProjectId?: string }
): void {
  const { requireVerifiedUser, requireAdmin, firebaseProjectId } = opts;

  // --- Produtos públicos (só ativos, sem dados internos) ---
  router.get('/products', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const area = String(req.query.area || '');
    const query = isArea(area)
      ? `products?select=id,area,name,description,price,billing_type,active&active=eq.true&area=eq.${area}&order=name.asc`
      : 'products?select=id,area,name,description,price,billing_type,active&active=eq.true&order=area.asc,name.asc';
    const result = await supabaseRest(query, 'GET');
    if (!result.ok || !Array.isArray(result.data)) {
      res.status(503).json({ error: 'Produtos indisponíveis no momento. Tente novamente.' });
      return;
    }
    res.json({ products: (result.data as Record<string, unknown>[]).map(publicProduct) });
  });

  // --- Checkout: repassa para a Edge Function create-payment (Supabase) ---
  // O ASAAS_API_KEY fica só nos Secrets do Supabase; o servidor nunca o vê.
  const createPaymentSchema = z.object({
    product_id: z.string().uuid(),
    name: z.string().min(2).max(120),
    email: z.string().email().max(254),
    cpf: z.string().min(11).max(14).optional(),
    billingType: z.enum(['PIX', 'CREDIT_CARD']).default('PIX'),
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

  router.post('/payments/create', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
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
    try {
      const resp = await fetch(`${cfg.url}/functions/v1/create-payment`, {
        method: 'POST',
        headers: {
          apikey: cfg.serviceRoleKey,
          Authorization: `Bearer ${cfg.serviceRoleKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(parsed.data),
      });
      const data = await resp.json().catch(() => ({}));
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

  // --- Pedidos do usuário logado + áreas pagas (para liberar acesso no site) ---
  router.get('/orders/mine', requireVerifiedUser, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.verifiedUser;
    if (!actor) {
      res.status(401).json({ error: 'Sessão não autenticada.' });
      return;
    }
    const result = await supabaseRest(
      `orders?select=id,product_id,area,customer_name,customer_email,billing_type,amount,status,created_at,paid_at&user_id=eq.${encodeURIComponent(actor.uid)}&order=created_at.desc&limit=50`,
      'GET'
    );
    if (!result.ok || !Array.isArray(result.data)) {
      res.status(503).json({ error: 'Pedidos indisponíveis no momento.' });
      return;
    }
    const orders = (result.data as Record<string, unknown>[]).map(publicOrder);
    const paidAreas = [...new Set(orders.filter((o) => o.status === 'PAID').map((o) => o.area))];
    res.json({ orders, paidAreas });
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
    area: z.enum(['treinamento', 'nutricao', 'marketing']),
    name: z.string().min(2).max(140),
    description: z.string().max(500).optional(),
    price: z.number().positive().max(100000),
    billing_type: z.enum(['PIX', 'CREDIT_CARD', 'BOTH']).default('BOTH'),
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
      const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/centralStaff`;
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
}
