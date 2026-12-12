export const ATTEMPT_KEY = 'gs-store-payment-attempt-v1';
export const ATTEMPT_LOCK = 'gs-store-payment-attempt-v1';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const phases = new Set(['prepared', 'submitted', 'paid', 'failed']);

// Receipt URLs grant access to a payment receipt. Keep them in page memory,
// outside the persisted recovery record, and reject every non-receipt URL.
export function safeSquareReceiptUrl(value, environment) {
  const host = environment === 'production' ? 'squareup\\.com' : environment === 'sandbox' ? 'squareupsandbox\\.com' : null;
  return host && typeof value === 'string' && value.length <= 2048 && value.trim() === value &&
    new RegExp(`^https://${host}/receipt/preview/[A-Za-z0-9_-]+/?$`).test(value) ? value : null;
}

// This deliberately excludes customer details, addresses and payment tokens.
function clean(value) {
  if (!value || value.version !== 1 || !UUID.test(value.id || '') ||
      !UUID.test(value.recovery_token || '') || !phases.has(value.phase) ||
      !['pickup', 'shipping'].includes(value.fulfilment) ||
      !Number.isSafeInteger(value.total_cents) || value.total_cents < 0 ||
      !Number.isSafeInteger(value.created_at) || typeof value.api_url !== 'string' ||
      !Array.isArray(value.items) || !value.items.length || value.items.length > 50) {
    throw Error('The saved payment reference needs the studio’s help. Please do not pay again.');
  }
  const seen = new Set();
  const items = value.items.map(row => {
    if (!UUID.test(row?.id || '') || !Number.isInteger(row.quantity) || row.quantity < 1 || row.quantity > 20 || seen.has(row.id)) {
      throw Error('The saved payment reference needs the studio’s help. Please do not pay again.');
    }
    seen.add(row.id);
    return { id: row.id, quantity: row.quantity };
  });
  return { version: 1, id: value.id, recovery_token: value.recovery_token,
    phase: value.phase, items, fulfilment: value.fulfilment,
    total_cents: value.total_cents, created_at: value.created_at, api_url: value.api_url };
}

export function createAttemptStore(storage) {
  const read = () => {
    const raw = storage.getItem(ATTEMPT_KEY);
    return raw ? clean(JSON.parse(raw)) : null;
  };
  const write = value => {
    const next = clean(value);
    const encoded = JSON.stringify(next);
    storage.setItem(ATTEMPT_KEY, encoded);
    if (storage.getItem(ATTEMPT_KEY) !== encoded) throw Error('This browser could not retain the payment reference. No payment was sent.');
    return next;
  };
  const matching = id => {
    const current = read();
    if (!current || current.id !== id) throw Error('The payment reference changed. Please check its status before continuing.');
    return current;
  };
  return {
    read,
    begin({ items, fulfilment, total_cents, api_url, id = crypto.randomUUID(), recovery_token = crypto.randomUUID(), created_at = Date.now() }) {
      if (read()) throw Error('An earlier payment is awaiting confirmation. Please check its status first.');
      return write({ version: 1, id, recovery_token, phase: 'prepared', items, fulfilment, total_cents, api_url, created_at });
    },
    submitted(id) {
      const current = matching(id);
      if (current.phase !== 'prepared') throw Error('This payment has already been submitted. Please check its status.');
      return write({ ...current, phase: 'submitted' });
    },
    observe(id, result) {
      const current = matching(id);
      if (result?.order_id !== id || !['paid', 'failed', 'pending', 'not_found'].includes(result.status)) {
        throw Error('Payment confirmation is unavailable. Please do not pay again.');
      }
      if (['paid', 'failed'].includes(current.phase)) return current;
      if (!['paid', 'failed'].includes(result.status)) return current;
      return write({ ...current, phase: result.status,
        total_cents: Number.isSafeInteger(result.total_cents) && result.total_cents >= 0 ? result.total_cents : current.total_cents });
    },
    rejectedBeforePayment(id) {
      const current = matching(id);
      return write({ ...current, phase: 'failed' });
    },
    clear(id) {
      const current = matching(id);
      if (current.phase === 'submitted') throw Error('Payment is still uncertain. Please do not pay again.');
      storage.removeItem(ATTEMPT_KEY);
      if (storage.getItem(ATTEMPT_KEY) !== null) throw Error('The payment reference could not be cleared. Please refresh.');
    },
  };
}

// One same-origin tab owns payment preparation/submission at a time. A reload
// releases the browser lock but retains the submitted reference in local storage.
export async function withPaymentLock(locks, work) {
  if (!locks?.request) throw Error('This browser cannot safely recover interrupted payments. Please use an up-to-date browser or contact the studio.');
  return locks.request(ATTEMPT_LOCK, { mode: 'exclusive', ifAvailable: true }, async lock => {
    if (!lock) throw Error('A payment is being checked in another store tab. Please return to that tab.');
    return work();
  });
}
