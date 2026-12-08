// Checkout no próprio site (sem redirecionar): Pix com QR Code + copia e cola,
// ou cartão de crédito processado pelo Asaas.
// O número do cartão NUNCA é salvo no nosso banco: ele só transita (HTTPS)
// até a Edge Function create-payment, que o repassa ao Asaas na criação
// da cobrança. O preço vem do servidor, nunca do navegador.
import { CheckCircle2, Copy, CreditCard, Loader2, Lock, QrCode, ShieldCheck, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { buildInstallmentOptions } from '../../utils/nexusLogic';

export interface CheckoutProduct {
  id: string;
  area: string;
  name: string;
  description: string;
  price: number;
  billing_type: string;
  max_installments?: number;
  active?: boolean;
}

interface CheckoutModalProps {
  product: CheckoutProduct;
  onClose: () => void;
}

type Step = 'form' | 'pix' | 'processing' | 'success' | 'error';

function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function CheckoutModal({ product, onClose }: CheckoutModalProps) {
  const { user, authReady, getIdToken, signInWithGoogle } = useAuth();
  const cardAvailable = product.billing_type === 'CREDIT_CARD' || product.billing_type === 'BOTH';
  const pixAvailable = product.billing_type === 'PIX' || product.billing_type === 'BOTH';
  const maxInstallments =
    product.max_installments ?? (product.area === 'vip' ? 12 : 1);

  const [name, setName] = useState(user?.displayName || '');
  const [email, setEmail] = useState(user?.email || '');
  const [cpf, setCpf] = useState('');
  const [billingType, setBillingType] = useState<'PIX' | 'CREDIT_CARD'>(() =>
    product.area === 'vip' && cardAvailable ? 'CREDIT_CARD' : pixAvailable ? 'PIX' : 'CREDIT_CARD'
  );
  const [installmentCount, setInstallmentCount] = useState<number>(() =>
    product.area === 'vip' && maxInstallments >= 12 ? 12 : 1
  );
  const [cardHolder, setCardHolder] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCcv, setCardCcv] = useState('');
  const [step, setStep] = useState<Step>('form');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [orderId, setOrderId] = useState('');
  const [pixPayload, setPixPayload] = useState('');
  const [pixImage, setPixImage] = useState('');
  const [pixExpiration, setPixExpiration] = useState('');
  const [copied, setCopied] = useState(false);
  const pollRef = useRef<number | null>(null);

  const installmentOptions = useMemo(
    () => buildInstallmentOptions(product.price, maxInstallments),
    [maxInstallments, product.price]
  );

  const selectedInstallment =
    installmentOptions.find((o) => o.count === installmentCount) ||
    installmentOptions[0];

  useEffect(() => {
    if (!pixAvailable && cardAvailable) setBillingType('CREDIT_CARD');
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [cardAvailable, pixAvailable]);

  useEffect(() => {
    if ((step !== 'pix' && step !== 'processing') || !orderId) return;
    const check = async () => {
      try {
        const resp = await fetch(`/api/orders/${orderId}/status`);
        const data = (await resp.json()) as { status?: string };
        const status = String(data.status || '').toUpperCase();
        if (status === 'PAID' || status === 'CONFIRMED' || status === 'RECEIVED') {
          if (pollRef.current) window.clearInterval(pollRef.current);
          setStep('success');
        } else if (['OVERDUE', 'CANCELLED', 'REFUNDED', 'CHARGEBACK', 'FAILED'].includes(status)) {
          if (pollRef.current) window.clearInterval(pollRef.current);
          setError(
            status === 'OVERDUE'
              ? 'Este Pix venceu. Gere um novo Pix para concluir a compra.'
              : 'Este pagamento foi cancelado ou estornado. Tente novamente.'
          );
          setStep('error');
        }
      } catch {
        // Continua tentando até o prazo do Pix.
      }
    };
    void check();
    pollRef.current = window.setInterval(check, 5000);
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [step, orderId]);

  const submit = async () => {
    if (busy) return; // anti duplo clique
    if (!user) {
      setError('Faça login para concluir a compra.');
      return;
    }
    setError(null);
    const cleanCpf = cpf.replace(/\D/g, '');
    if (name.trim().length < 2 || !email.includes('@') || cleanCpf.length !== 11) {
      setError('Confira nome, e-mail e CPF (11 dígitos).');
      return;
    }
    if (billingType === 'CREDIT_CARD') {
      const [mm, yy] = cardExpiry.split('/');
      if (
        cardHolder.trim().length < 2 ||
        cardNumber.replace(/\D/g, '').length < 13 ||
        !mm ||
        !yy ||
        cardCcv.replace(/\D/g, '').length < 3
      ) {
        setError('Confira os dados do cartão (nome, número, validade MM/AA e CVV).');
        return;
      }
    }
    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        product_id: product.id,
        name: name.trim(),
        email: email.trim().toLowerCase(),
        cpf: cleanCpf,
        billingType,
        user_id: user?.uid || undefined,
      };
      if (billingType === 'CREDIT_CARD') {
        const [mm, yy] = cardExpiry.split('/');
        if (maxInstallments > 1 && installmentCount > 1) {
          body.installmentCount = installmentCount;
        }
        body.creditCard = {
          holderName: cardHolder.trim(),
          number: cardNumber.replace(/\D/g, ''),
          expiryMonth: mm,
          expiryYear: yy.length === 2 ? `20${yy}` : yy,
          ccv: cardCcv.replace(/\D/g, ''),
        };
        body.creditCardHolderInfo = {
          name: name.trim(),
          email: email.trim().toLowerCase(),
          cpfCnpj: cleanCpf,
        };
      }
      const idToken = await getIdToken();
      if (!idToken) {
        setError('Sua sessão expirou. Faça login novamente para concluir a compra.');
        setBusy(false);
        return;
      }
      const resp = await fetch('/api/payments/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(body),
      });
      const data = (await resp.json()) as {
        error?: string;
        details?: string;
        order_id?: string;
        payment_id?: string;
        status?: string;
        already_paid?: boolean;
        pix?: { payload?: string; encodedImage?: string; expirationDate?: string } | null;
        invoiceUrl?: string;
      };
      if (!resp.ok) {
        setError(data.error || 'Não foi possível criar a cobrança. Tente novamente.');
        setStep('error');
        return;
      }
      setOrderId(String(data.order_id || ''));
      const status = String(data.status || '').toUpperCase();
      if (status === 'PAID' || status === 'CONFIRMED' || status === 'RECEIVED' || data.already_paid) {
        setStep('success');
        return;
      }
      if (billingType === 'PIX') {
        setPixPayload(String(data.pix?.payload || ''));
        setPixImage(String(data.pix?.encodedImage || ''));
        setPixExpiration(String(data.pix?.expirationDate || ''));
        setStep('pix');
      } else if (status === 'PENDING') {
        // Cartão em análise pelo gateway: acompanha até confirmar ou recusar.
        setStep('processing');
      } else {
        setError('O pagamento não foi autorizado. Confira os dados do cartão ou tente outro meio de pagamento.');
        setStep('error');
      }
    } catch {
      setError('Falha de conexão. Verifique sua internet e tente novamente.');
      setStep('error');
    } finally {
      setBusy(false);
    }
  };

  const copyPix = async () => {
    try {
      await navigator.clipboard.writeText(pixPayload);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Não foi possível copiar. Selecione o código manualmente.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-6 space-y-5 max-h-[92vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold uppercase text-white">Checkout seguro</h2>
            <p className="text-sm text-slate-300">{product.name}</p>
            <p className="text-lg font-bold text-emerald-400">
              {formatBRL(product.price)}
              {maxInstallments > 1 && (
                <span className="ml-2 text-xs font-semibold text-amber-300">
                  (ou até {maxInstallments}x de {formatBRL(product.price / maxInstallments)})
                </span>
              )}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar checkout" className="rounded-lg border border-slate-700 p-2 text-slate-300 hover:text-white">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {authReady && !user ? (
          <div className="space-y-4 text-center">
            <Lock className="h-10 w-10 text-emerald-400 mx-auto" aria-hidden="true" />
            <h3 className="font-bold text-white text-lg">Faça login para comprar</h3>
            <p className="text-sm text-slate-300">
              O checkout é liberado somente para usuários autenticados, para o acesso ser
              vinculado à sua conta e liberado automaticamente após o pagamento.
            </p>
            <button
              type="button"
              onClick={() => void signInWithGoogle(true).catch(() => setError('Não foi possível entrar com o Google. Tente novamente.'))}
              className="w-full rounded-xl bg-emerald-500 px-4 py-3 text-sm font-bold uppercase tracking-wider text-slate-950 hover:bg-emerald-400"
            >
              Entrar com Google
            </button>
            {error && <p className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{error}</p>}
            <button type="button" onClick={onClose} className="w-full rounded-xl border border-slate-700 px-4 py-3 text-sm font-bold text-slate-300">Fechar</button>
          </div>
        ) : step === 'form' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {pixAvailable && (
                <button type="button" onClick={() => setBillingType('PIX')} className={`rounded-xl border px-3 py-3 text-sm font-bold ${billingType === 'PIX' ? 'border-emerald-400 bg-emerald-400/10 text-emerald-300' : 'border-slate-700 text-slate-300'}`}>
                  <QrCode className="h-4 w-4 inline mr-2" aria-hidden="true" /> Pix
                </button>
              )}
              {cardAvailable && (
                <button type="button" onClick={() => setBillingType('CREDIT_CARD')} className={`rounded-xl border px-3 py-3 text-sm font-bold ${billingType === 'CREDIT_CARD' ? 'border-sky-400 bg-sky-400/10 text-sky-300' : 'border-slate-700 text-slate-300'}`}>
                  <CreditCard className="h-4 w-4 inline mr-2" aria-hidden="true" />
                  {maxInstallments > 1 ? `Cartão (até ${maxInstallments}x)` : 'Cartão'}
                </button>
              )}
            </div>

            <label className="block text-xs font-semibold text-slate-300">
              Nome completo
              <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" autoComplete="name" />
            </label>
            <label className="block text-xs font-semibold text-slate-300">
              E-mail
              <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" autoComplete="email" />
            </label>
            <label className="block text-xs font-semibold text-slate-300">
              CPF
              <input value={cpf} onChange={(e) => setCpf(e.target.value)} inputMode="numeric" placeholder="000.000.000-00" className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" autoComplete="off" />
            </label>

            {billingType === 'CREDIT_CARD' && (
              <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
                {maxInstallments > 1 && (
                  <label className="block text-xs font-semibold text-slate-300">
                    Parcelamento no cartão (sem juros)
                    <select
                      value={installmentCount}
                      onChange={(e) => setInstallmentCount(Number(e.target.value))}
                      className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white"
                    >
                      {installmentOptions.map((opt) => (
                        <option key={opt.count} value={opt.count}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="block text-xs font-semibold text-slate-300">
                  Nome no cartão
                  <input value={cardHolder} onChange={(e) => setCardHolder(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" autoComplete="cc-name" />
                </label>
                <label className="block text-xs font-semibold text-slate-300">
                  Número do cartão
                  <input value={cardNumber} onChange={(e) => setCardNumber(e.target.value)} inputMode="numeric" placeholder="0000 0000 0000 0000" className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" autoComplete="cc-number" />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-xs font-semibold text-slate-300">
                    Validade (MM/AA)
                    <input value={cardExpiry} onChange={(e) => setCardExpiry(e.target.value)} placeholder="MM/AA" className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" autoComplete="cc-exp" />
                  </label>
                  <label className="block text-xs font-semibold text-slate-300">
                    CVV
                    <input value={cardCcv} onChange={(e) => setCardCcv(e.target.value)} inputMode="numeric" placeholder="123" className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white" autoComplete="cc-csc" />
                  </label>
                </div>
              </div>
            )}

            {error && <p className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">{error}</p>}
            <button type="button" onClick={() => void submit()} disabled={busy} className="w-full rounded-xl bg-emerald-500 px-4 py-3 text-sm font-bold uppercase tracking-wider text-slate-950 hover:bg-emerald-400 disabled:opacity-60">
              {busy ? <Loader2 className="h-4 w-4 animate-spin inline mr-2" aria-hidden="true" /> : null}
              {billingType === 'PIX'
                ? `Gerar Pix · ${formatBRL(product.price)}`
                : selectedInstallment && selectedInstallment.count > 1
                  ? `Pagar ${selectedInstallment.count}x de ${formatBRL(selectedInstallment.perInstallment)}`
                  : `Pagar ${formatBRL(product.price)}`}
            </button>
            <p className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Pagamento processado pelo Asaas. Não armazenamos o número do seu cartão.
            </p>
          </div>
        )}

        {step === 'pix' && (
          <div className="space-y-4 text-center">
            <h3 className="font-bold text-white">Pague com Pix · {formatBRL(product.price)}</h3>
            {pixImage ? (
              <img src={`data:image/png;base64,${pixImage}`} alt="QR Code do Pix" className="mx-auto h-56 w-56 rounded-xl bg-white p-2" />
            ) : (
              <p className="text-sm text-slate-300">QR Code indisponível — use o copia e cola abaixo.</p>
            )}
            <p className="text-xs text-slate-400">
              Status: aguardando pagamento. Assim que o Pix for confirmado, seu acesso é liberado automaticamente.
              {pixExpiration
                ? ` Este Pix vale até ${new Date(pixExpiration).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}.`
                : ''}
            </p>
            <div className="rounded-xl border border-slate-700 bg-slate-950 p-3 text-left">
              <p className="break-all text-[11px] text-slate-300">{pixPayload}</p>
            </div>
            <button type="button" onClick={() => void copyPix()} className="w-full rounded-xl bg-emerald-500 px-4 py-3 text-sm font-bold uppercase text-slate-950 hover:bg-emerald-400">
              <Copy className="h-4 w-4 inline mr-2" aria-hidden="true" /> {copied ? 'Copiado!' : 'Copiar código Pix'}
            </button>
            <button type="button" onClick={onClose} className="w-full rounded-xl border border-slate-700 px-4 py-3 text-sm font-bold text-slate-300">Fechar</button>
          </div>
        )}

        {step === 'processing' && (
          <div className="space-y-4 text-center">
            <Loader2 className="h-10 w-10 text-sky-400 mx-auto animate-spin" aria-hidden="true" />
            <h3 className="font-bold text-white text-lg">Pagamento em análise</h3>
            <p className="text-sm text-slate-300">
              O gateway está confirmando seu cartão. Não feche esta janela — assim que confirmar, seu acesso é liberado automaticamente.
            </p>
            <button type="button" onClick={onClose} className="w-full rounded-xl border border-slate-700 px-4 py-3 text-sm font-bold text-slate-300">Fechar</button>
          </div>
        )}

        {step === 'success' && (
          <div className="space-y-4 text-center">
            <CheckCircle2 className="h-12 w-12 text-emerald-400 mx-auto" aria-hidden="true" />
            <h3 className="font-bold text-white text-lg">Pagamento confirmado!</h3>
            <p className="text-sm text-slate-300">
              Seu acesso a {product.name} foi liberado na sua conta. Recarregue a página da Central para ver tudo desbloqueado.
            </p>
            <button type="button" onClick={onClose} className="w-full rounded-xl bg-emerald-500 px-4 py-3 text-sm font-bold uppercase text-slate-950 hover:bg-emerald-400">Continuar</button>
          </div>
        )}

        {step === 'error' && (
          <div className="space-y-4 text-center">
            <h3 className="font-bold text-white text-lg">Não foi possível concluir</h3>
            <p className="text-sm text-slate-300">{error || 'Tente novamente em alguns instantes.'}</p>
            <button type="button" onClick={() => setStep('form')} className="w-full rounded-xl bg-sky-500 px-4 py-3 text-sm font-bold uppercase text-slate-950 hover:bg-sky-400">Voltar e tentar novamente</button>
          </div>
        )}
      </div>
    </div>
  );
}
