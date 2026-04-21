export interface CashfreeCheckoutPayload {
  paymentSessionId: string;
  orderId: string;
}

export class CashfreeCheckoutError extends Error {
  code: string;
  detail?: string;

  constructor(message: string, code = 'cashfree_checkout_error', detail?: string) {
    super(message);
    this.name = 'CashfreeCheckoutError';
    this.code = code;
    this.detail = detail;
  }
}

interface CashfreeCheckoutResult {
  error?: {
    message?: string;
    code?: string;
  };
  redirect?: boolean;
}

interface CashfreeInstance {
  checkout: (options: {
    paymentSessionId: string;
    redirectTarget?: '_modal' | '_self' | '_blank';
  }) => Promise<CashfreeCheckoutResult>;
}

declare global {
  interface Window {
    Cashfree?: (options: { mode: 'sandbox' | 'production' }) => CashfreeInstance;
  }
}

let cashfreeScriptPromise: Promise<void> | null = null;

function normalizedMode(raw: unknown): 'sandbox' | 'production' {
  const value = String(raw ?? '').trim().toLowerCase();
  return value === 'production' ? 'production' : 'sandbox';
}

function loadCashfreeScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new CashfreeCheckoutError('Cashfree is unavailable in this environment.', 'unavailable'));
  }
  if (window.Cashfree) return Promise.resolve();
  if (cashfreeScriptPromise) return cashfreeScriptPromise;

  cashfreeScriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
    script.async = true;
    script.onload = () => {
      if (window.Cashfree) resolve();
      else reject(new CashfreeCheckoutError('Failed to initialize Cashfree checkout.', 'load_failed'));
    };
    script.onerror = () => reject(new CashfreeCheckoutError('Failed to load Cashfree SDK.', 'load_failed'));
    document.body.appendChild(script);
  }).finally(() => {
    cashfreeScriptPromise = null;
  });

  return cashfreeScriptPromise;
}

export async function openCashfreeCheckout(payload: CashfreeCheckoutPayload): Promise<void> {
  await loadCashfreeScript();
  if (!window.Cashfree) {
    throw new CashfreeCheckoutError('Cashfree SDK is not available.', 'unavailable');
  }

  const mode = normalizedMode(import.meta.env.VITE_CASHFREE_MODE);
  const cashfree = window.Cashfree({ mode });

  const result = await cashfree.checkout({
    paymentSessionId: payload.paymentSessionId,
    redirectTarget: '_modal',
  });

  if (result?.error) {
    throw new CashfreeCheckoutError(
      result.error.message || 'Payment was not completed.',
      result.error.code || 'payment_failed',
      result.error.message
    );
  }
}

