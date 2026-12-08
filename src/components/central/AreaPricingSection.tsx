// Planos e preços públicos de uma área (Treinamento, Nutrição ou Digital Fitness).
// Os produtos vêm de /api/products (Supabase); o checkout abre no próprio site.
// Visitante pode ver os planos, mas ao clicar em comprar precisa estar
// logado: sem login, abre a tela de autenticação e, após entrar, o
// checkout do plano escolhido abre automaticamente.
import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { CheckoutModal, type CheckoutProduct } from './CheckoutModal';
import { NexusVipCard } from './NexusVipCard';

function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

interface AreaPricingSectionProps {
  area: string;
  title: string;
  onOpenAuth?: () => void;
}

export function AreaPricingSection({ area, title, onOpenAuth }: AreaPricingSectionProps) {
  const { user } = useAuth();
  const [products, setProducts] = useState<CheckoutProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<CheckoutProduct | null>(null);
  const [pendingAfterLogin, setPendingAfterLogin] = useState<CheckoutProduct | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const resp = await fetch(`/api/products?area=${encodeURIComponent(area)}`);
        const data = (await resp.json()) as { products?: CheckoutProduct[] };
        if (!cancelled) setProducts(Array.isArray(data.products) ? data.products : []);
      } catch {
        if (!cancelled) setProducts([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [area]);

  // Depois que o usuário faz login, abre o checkout do plano que ele clicou.
  // O sessionStorage cobre o login com Google por redirect no celular
  // (a página recarrega e o estado em memória se perde).
  useEffect(() => {
    if (!user) return;
    if (pendingAfterLogin) {
      setSelected(pendingAfterLogin);
      setPendingAfterLogin(null);
      sessionStorage.removeItem('nexusfit-pending-checkout');
      return;
    }
    const pendingId = sessionStorage.getItem('nexusfit-pending-checkout');
    if (pendingId && products.length > 0) {
      const found = products.find((p) => p.id === pendingId);
      if (found) {
        setSelected(found);
        sessionStorage.removeItem('nexusfit-pending-checkout');
      }
    }
  }, [user, pendingAfterLogin, products]);

  const handleBuy = (product: CheckoutProduct) => {
    if (!user) {
      setPendingAfterLogin(product);
      sessionStorage.setItem('nexusfit-pending-checkout', product.id);
      onOpenAuth?.();
      return;
    }
    setSelected(product);
  };

  return (
    <div className="space-y-5">
      <div className="nexus-glass rounded-2xl p-6 space-y-4">
        <h2 className="font-display text-xl font-bold uppercase text-white">Planos · {title}</h2>
        {loading ? (
          <p className="text-sm text-slate-400">Carregando planos…</p>
        ) : products.length === 0 ? (
          <p className="text-sm text-slate-300">
            Os planos desta área ainda não foram publicados. Fale com o responsável técnico ou volte em breve.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {products.map((product) => (
              <div key={product.id} className="rounded-xl border border-slate-700 bg-slate-900/60 p-4 space-y-2">
                <h3 className="font-bold text-white">{product.name}</h3>
                {product.description && <p className="text-xs text-slate-300">{product.description}</p>}
                <p className="text-lg font-bold text-emerald-400">{formatBRL(product.price)}</p>
                {(product.max_installments ?? 1) > 1 && product.billing_type !== 'PIX' && (
                  <p className="text-xs text-slate-300">
                    ou em até {product.max_installments}x de{' '}
                    {formatBRL(product.price / (product.max_installments ?? 1))} no cartão
                  </p>
                )}
                <p className="text-[11px] text-slate-400">
                  {product.billing_type === 'PIX' ? 'Pagamento via Pix' : product.billing_type === 'CREDIT_CARD' ? 'Pagamento via cartão' : 'Pix ou cartão'}
                </p>
                <button
                  type="button"
                  onClick={() => handleBuy(product)}
                  className="w-full rounded-lg bg-emerald-500 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-emerald-400"
                >
                  Comprar agora
                </button>
              </div>
            ))}
          </div>
        )}
        {selected && <CheckoutModal product={selected} onClose={() => setSelected(null)} />}
      </div>

      <NexusVipCard compact onOpenAuth={onOpenAuth} />
    </div>
  );
}
