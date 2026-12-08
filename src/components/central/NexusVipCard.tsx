import { Check, Crown, ShieldCheck, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { formatCurrencyBRL, NEXUS_VIP_PLAN } from '../../utils/nexusLogic';
import { CheckoutModal, type CheckoutProduct } from './CheckoutModal';

interface NexusVipCardProps {
  compact?: boolean;
  onOpenAuth?: () => void;
}

const FALLBACK_VIP_PRODUCT: CheckoutProduct = {
  id: NEXUS_VIP_PLAN.fallbackId,
  area: NEXUS_VIP_PLAN.area,
  name: NEXUS_VIP_PLAN.name,
  description: NEXUS_VIP_PLAN.description,
  price: NEXUS_VIP_PLAN.price,
  billing_type: NEXUS_VIP_PLAN.billingType,
  max_installments: NEXUS_VIP_PLAN.maxInstallments,
  active: true,
};

export function NexusVipCard({ compact = false, onOpenAuth }: NexusVipCardProps) {
  const { user, isVip } = useAuth();
  const [vipProduct, setVipProduct] = useState<CheckoutProduct>(FALLBACK_VIP_PRODUCT);
  const [showCheckout, setShowCheckout] = useState(false);
  const [pendingAfterLogin, setPendingAfterLogin] = useState(false);

  // Depois que o usuário faz login, abre o checkout do VIP automaticamente.
  // O sessionStorage cobre o login com Google por redirect no celular.
  useEffect(() => {
    if (!user) return;
    if (pendingAfterLogin || sessionStorage.getItem('nexusfit-pending-checkout') === 'vip') {
      setShowCheckout(true);
      setPendingAfterLogin(false);
      sessionStorage.removeItem('nexusfit-pending-checkout');
    }
  }, [user, pendingAfterLogin]);

  const handleSubscribe = () => {
    if (!user) {
      setPendingAfterLogin(true);
      sessionStorage.setItem('nexusfit-pending-checkout', 'vip');
      onOpenAuth?.();
      return;
    }
    setShowCheckout(true);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const resp = await fetch('/api/products?area=vip');
        if (!resp.ok || cancelled) return;
        const data = (await resp.json()) as { products?: CheckoutProduct[] };
        const found = Array.isArray(data.products)
          ? data.products.find((p) => p.area === 'vip') || data.products[0]
          : undefined;
        if (found && !cancelled) {
          setVipProduct({
            ...found,
            max_installments: found.max_installments || NEXUS_VIP_PLAN.maxInstallments,
          });
        }
      } catch {
        // Mantém configuração padrão R$ 300 em até 12x
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const maxInstallments = vipProduct.max_installments || NEXUS_VIP_PLAN.maxInstallments;
  const installmentValue = vipProduct.price / maxInstallments;

  return (
    <>
      <section
        aria-label="Plano Nexus VIP"
        className={`relative overflow-hidden rounded-2xl border border-amber-400/35 bg-gradient-to-br from-slate-900/95 via-[#0c1426] to-amber-950/25 ${
          compact ? 'p-5' : 'p-6 sm:p-8'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-400/45 bg-amber-400/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-200">
                <Crown className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                <span>Plano Nexus VIP</span>
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-200/90">
                <Sparkles className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                <span>Acesso total às 3 categorias + Selo VIP</span>
              </span>
            </div>

            <h2
              className={`font-display font-bold uppercase tracking-tight text-white ${
                compact ? 'text-xl sm:text-2xl' : 'text-2xl sm:text-3xl'
              }`}
            >
              Desbloqueie Treinamento, Nutrição, Digital Fitness e Selo VIP
            </h2>

            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              {vipProduct.description}
            </p>

            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs text-slate-200">
              {[
                'Acesso liberado em Treinamento individual',
                'Acesso liberado em Nutrição personalizada',
                'Acesso global completo em Digital Fitness',
                'Selo exclusivo VIP no Chat da Comunidade',
              ].map((benefit) => (
                <li key={benefit} className="flex items-start gap-2">
                  <Check
                    className="h-4 w-4 text-amber-300 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{benefit}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="shrink-0 lg:w-72 rounded-xl border border-amber-400/30 bg-slate-950/80 p-5 space-y-4">
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-200/80">
                Investimento Completo
              </p>
              <div className="flex items-baseline gap-2">
                <span className="font-display text-3xl sm:text-4xl font-bold text-white tabular-nums">
                  {formatCurrencyBRL(vipProduct.price)}
                </span>
              </div>
              <p className="text-xs font-semibold text-amber-300 tabular-nums">
                em até {maxInstallments}x de {formatCurrencyBRL(installmentValue)} no cartão
              </p>
              <p className="text-[11px] text-slate-400">
                Ou pagamento instantâneo via Pix à vista
              </p>
            </div>

            {isVip ? (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-amber-400/40 bg-amber-400/15 px-4 py-3 text-xs font-bold uppercase tracking-wider text-amber-200">
                <ShieldCheck className="h-4 w-4 text-amber-300" aria-hidden="true" />
                <span>Seu Acesso VIP Está Ativo</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleSubscribe}
                className="w-full rounded-xl bg-amber-400 px-4 py-3 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-amber-300 transition-colors"
              >
                Assinar Nexus VIP (até {maxInstallments}x)
              </button>
            )}
          </div>
        </div>
      </section>

      {showCheckout && (
        <CheckoutModal
          product={vipProduct}
          onClose={() => setShowCheckout(false)}
        />
      )}
    </>
  );
}
