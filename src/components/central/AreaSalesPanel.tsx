// Painel do responsável técnico: só vê e edita os produtos e pedidos
// da PRÓPRIA área. O servidor (/api/admin/*) impõe o limite pela área
// do responsável logado — o front apenas não exibe as outras áreas.
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import type { CheckoutProduct } from './CheckoutModal';

interface AdminOrder {
  id: string;
  area: string;
  customer_name: string;
  customer_email: string;
  billing_type: string;
  amount: number;
  status: string;
  created_at: string;
}

const STATUS_LABEL: Record<string, string> = {
  PENDING: 'Pendente',
  CONFIRMED: 'Confirmado',
  RECEIVED: 'Recebido',
  PAID: 'Pago',
  OVERDUE: 'Vencido',
  CANCELLED: 'Cancelado',
};

function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function AreaSalesPanel({ area, title }: { area: string; title: string }) {
  const { getIdToken } = useAuth();
  const [products, setProducts] = useState<CheckoutProduct[]>([]);
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editingPrice, setEditingPrice] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newBilling, setNewBilling] = useState<'PIX' | 'CREDIT_CARD' | 'BOTH'>('BOTH');
  const [creating, setCreating] = useState(false);

  const authHeaders = useCallback(async (): Promise<Record<string, string>> => {
    const token = await getIdToken();
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, [getIdToken]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = await authHeaders();
      const [prodResp, orderResp] = await Promise.all([
        fetch('/api/admin/products', { headers }),
        fetch('/api/admin/orders', { headers }),
      ]);
      const prodData = (await prodResp.json()) as { products?: CheckoutProduct[]; error?: string };
      const orderData = (await orderResp.json()) as { orders?: AdminOrder[]; error?: string };
      if (!prodResp.ok) throw new Error(prodData.error || 'Não foi possível carregar os produtos.');
      if (!orderResp.ok) throw new Error(orderData.error || 'Não foi possível carregar os pedidos.');
      setProducts(Array.isArray(prodData.products) ? prodData.products : []);
      setOrders(Array.isArray(orderData.orders) ? orderData.orders : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar o painel.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    void load();
  }, [load]);

  const savePrice = async (product: CheckoutProduct) => {
    const raw = editingPrice[product.id];
    const value = Number(String(raw ?? '').replace(',', '.'));
    if (!Number.isFinite(value) || value <= 0) {
      setError('Informe um preço válido maior que zero.');
      return;
    }
    setSavingId(product.id);
    setError(null);
    try {
      const headers = await authHeaders();
      const resp = await fetch(`/api/admin/products/${product.id}`, {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ price: value }),
      });
      const data = (await resp.json()) as { error?: string; product?: CheckoutProduct };
      if (!resp.ok) throw new Error(data.error || 'Não foi possível atualizar o preço.');
      setProducts((prev) => prev.map((p) => (p.id === product.id ? { ...p, price: value } : p)));
      setEditingPrice((prev) => ({ ...prev, [product.id]: '' }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar o preço.');
    } finally {
      setSavingId(null);
    }
  };

  const toggleActive = async (product: CheckoutProduct) => {
    setSavingId(product.id);
    setError(null);
    try {
      const headers = await authHeaders();
      const resp = await fetch(`/api/admin/products/${product.id}`, {
        method: 'PATCH',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !product.active }),
      });
      const data = (await resp.json()) as { error?: string; product?: CheckoutProduct };
      if (!resp.ok) throw new Error(data.error || 'Não foi possível alterar o produto.');
      setProducts((prev) =>
        prev.map((p) => (p.id === product.id ? { ...p, active: !product.active } : p))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao alterar o produto.');
    } finally {
      setSavingId(null);
    }
  };

  const deleteProduct = async (product: CheckoutProduct) => {
    setDeletingId(product.id);
    setError(null);
    try {
      const headers = await authHeaders();
      const resp = await fetch(`/api/admin/products/${product.id}`, {
        method: 'DELETE',
        headers,
      });
      const data = (await resp.json()) as { error?: string };
      if (!resp.ok) throw new Error(data.error || 'Não foi possível excluir o produto.');
      setProducts((prev) => prev.filter((p) => p.id !== product.id));
      setConfirmingDelete(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir o produto.');
    } finally {
      setDeletingId(null);
    }
  };

  const createProduct = async () => {
    const value = Number(newPrice.replace(',', '.'));
    if (newName.trim().length < 2 || !Number.isFinite(value) || value <= 0) {
      setError('Informe o nome do produto e um preço válido.');
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const headers = await authHeaders();
      const resp = await fetch('/api/admin/products', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ area, name: newName.trim(), price: value, billing_type: newBilling, active: true }),
      });
      const data = (await resp.json()) as { error?: string; product?: CheckoutProduct };
      if (!resp.ok) throw new Error(data.error || 'Não foi possível criar o produto.');
      const created = data.product;
      if (created) setProducts((prev) => [...prev, created]);
      setNewName('');
      setNewPrice('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar o produto.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="nexus-glass rounded-2xl p-6 space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold uppercase text-white">Preços e vendas · {title}</h2>
        <p className="text-xs text-slate-400">Você gerencia apenas os produtos e pedidos de {title}. Alterar um preço não muda pedidos já feitos.</p>
      </div>
      {error && <p className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{error}</p>}
      {loading ? (
        <p className="text-sm text-slate-400">Carregando painel…</p>
      ) : (
        <>
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-white">Produtos e preços</h3>
            {products.length === 0 && <p className="text-sm text-slate-300">Nenhum produto cadastrado nesta área ainda.</p>}
            {products.map((product) => (
              <div key={product.id} className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-slate-700 bg-slate-900/60 p-3">
                <div className="flex-1">
                  <p className="font-bold text-white text-sm">{product.name}</p>
                  <p className="text-xs text-slate-400">{product.billing_type === 'PIX' ? 'Pix' : product.billing_type === 'CREDIT_CARD' ? 'Cartão' : 'Pix ou cartão'}</p>
                </div>
                <span className="text-emerald-400 font-bold">{formatBRL(product.price)}</span>
                {product.active === false && (
                  <span className="rounded-full border border-slate-600 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-400">
                    Inativo
                  </span>
                )}
                <input
                  value={editingPrice[product.id] ?? ''}
                  onChange={(e) => setEditingPrice((prev) => ({ ...prev, [product.id]: e.target.value }))}
                  placeholder="Novo preço"
                  inputMode="decimal"
                  className="w-32 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
                <button
                  type="button"
                  disabled={savingId === product.id}
                  onClick={() => void savePrice(product)}
                  className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold uppercase text-slate-950 hover:bg-sky-400 disabled:opacity-60"
                >
                  Salvar preço
                </button>
                <button
                  type="button"
                  disabled={savingId === product.id}
                  onClick={() => void toggleActive(product)}
                  className="rounded-lg border border-slate-600 px-4 py-2 text-xs font-bold uppercase text-slate-300 hover:bg-slate-800 disabled:opacity-60"
                >
                  {product.active === false ? 'Ativar' : 'Desativar'}
                </button>
                {confirmingDelete === product.id ? (
                  <span className="flex gap-2">
                    <button
                      type="button"
                      disabled={deletingId === product.id}
                      onClick={() => void deleteProduct(product)}
                      className="rounded-lg bg-rose-500 px-4 py-2 text-xs font-bold uppercase text-white hover:bg-rose-400 disabled:opacity-60"
                    >
                      Confirmar exclusão
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmingDelete(null)}
                      className="rounded-lg border border-slate-600 px-3 py-2 text-xs font-bold uppercase text-slate-300"
                    >
                      Cancelar
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmingDelete(product.id)}
                    className="rounded-lg border border-rose-500/50 px-4 py-2 text-xs font-bold uppercase text-rose-300 hover:bg-rose-500/10"
                  >
                    Excluir
                  </button>
                )}
              </div>
            ))}
            <div className="flex flex-col sm:flex-row gap-2 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nome do novo produto" className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white" />
              <input value={newPrice} onChange={(e) => setNewPrice(e.target.value)} placeholder="Preço (R$)" inputMode="decimal" className="w-32 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white" />
              <select value={newBilling} onChange={(e) => setNewBilling(e.target.value as typeof newBilling)} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white">
                <option value="BOTH">Pix ou cartão</option>
                <option value="PIX">Só Pix</option>
                <option value="CREDIT_CARD">Só cartão</option>
              </select>
              <button type="button" disabled={creating} onClick={() => void createProduct()} className="rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold uppercase text-slate-950 hover:bg-emerald-400 disabled:opacity-60">
                Criar produto
              </button>
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-bold text-white">Vendas da área ({orders.length})</h3>
            {orders.length === 0 ? (
              <p className="text-sm text-slate-300">Nenhum pedido registrado nesta área ainda.</p>
            ) : (
              <div className="space-y-2">
                {orders.slice(0, 20).map((order) => (
                  <div key={order.id} className="flex flex-col sm:flex-row sm:items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/60 px-3 py-2 text-sm">
                    <span className="flex-1 text-white">{order.customer_name} <span className="text-slate-400">({order.customer_email})</span></span>
                    <span className="text-emerald-400 font-bold">{formatBRL(order.amount)}</span>
                    <span className="text-slate-300">{order.billing_type === 'PIX' ? 'Pix' : 'Cartão'}</span>
                    <span className="text-slate-300">{STATUS_LABEL[order.status] || order.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
