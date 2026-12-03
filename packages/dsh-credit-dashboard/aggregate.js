/**
 * dsh-credit-dashboard · pure data helpers
 *
 * No DOM / browser / DSH dependency: Node can import this file directly for
 * unit tests. client.js keeps an inlined copy of the same functions so the
 * browser half stays self-contained — when editing here, keep client.js in sync.
 */

export const PROVIDERS = Object.freeze([
  { id: 'trae', label: 'Trae', route: 'dsh-connect-trae' },
  { id: 'workbuddy', label: 'WorkBuddy', route: 'dsh-connect-workbuddy' },
  { id: 'qoder', label: 'Qoder', route: 'dsh-connect-qoder' },
]);

export function asNumber(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function firstNumber(...values) {
  for (const value of values) {
    const n = asNumber(value);
    if (n !== null) return n;
  }
  return null;
}

/**
 * Turn one provider's /usage payload into a flat card model.
 * `credits` (from /account-credits) is optional and only enriches the list.
 */
export function normalizeProvider(provider, usage, credits) {
  const base = {
    id: provider.id,
    label: provider.label,
    error: null,
    signedIn: false,
    account: '',
    balance: null,
    checkedIn: null,
    streak: null,
    accounts: [],
  };
  if (!usage || typeof usage !== 'object') return { ...base, error: '无数据' };
  if (usage.error) return { ...base, error: String(usage.error) };
  if (usage.status !== 'signed-in') return { ...base, error: '未登录' };

  const c = usage.credits && typeof usage.credits === 'object' ? usage.credits : {};
  let balance;
  if (provider.id === 'trae') {
    // Trae: total = 总额度, generalAvailable/available = 真正可用的余额
    balance = firstNumber(c.generalAvailable, c.available, c.total);
  } else {
    balance = firstNumber(c.total, c.available, c.balance);
  }

  const list = Array.isArray(usage.accounts) ? usage.accounts : [];
  const selected = list.find((a) => a && a.selected) || list[0] || null;
  const account = usage.accountName || selected?.accountName || '';
  const poolList = Array.isArray(usage.pool?.accounts) ? usage.pool.accounts : [];
  const poolOf = (name) => poolList.find((a) => a && a.accountName === name) || null;
  const poolSelected = poolOf(account) || poolList[0] || null;

  let checkedIn = null;
  let streak = null;
  if (provider.id === 'workbuddy') {
    checkedIn = usage.checkin?.todayCheckedIn ?? null;
    streak = asNumber(usage.checkin?.streakDays);
  }
  if (checkedIn === null) checkedIn = poolSelected?.checkedInToday ?? null;

  const creditList = Array.isArray(credits) ? credits : Array.isArray(credits?.accounts) ? credits.accounts : [];
  const creditOf = (a) => creditList.find((x) => x && (
    (a.id !== undefined && x.id === a.id)
    || (a.accountName !== undefined && x.accountName === a.accountName)
  )) || null;

  const accounts = list.filter(Boolean).map((a) => {
    const pool = poolOf(a.accountName);
    const extra = creditOf(a);
    return {
      name: a.accountName || '',
      selected: !!a.selected,
      checkedIn: pool?.checkedInToday ?? null,
      balance: firstNumber(
        pool?.credits,
        extra?.credits,
        extra?.generalAvailable,
        a.credits,
      ),
    };
  });

  return {
    ...base,
    signedIn: true,
    account,
    balance,
    checkedIn,
    streak,
    accounts,
  };
}

export function dateKeyOf(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

/** Append one sample to today's history; keep at most 288 samples (~24h @5min). */
export function recordSample(history, ts, cards) {
  const out = history && typeof history === 'object' ? { ...history } : {};
  const key = dateKeyOf(ts);
  const total = cards.reduce((sum, c) => sum + (c && typeof c.balance === 'number' ? c.balance : 0), 0);
  const day = out[key] && typeof out[key] === 'object' ? out[key] : { samples: [] };
  const samples = Array.isArray(day.samples) ? day.samples.slice(-287) : [];
  samples.push({
    ts,
    total,
    per: Object.fromEntries(cards.filter(Boolean).map((c) => [c.id, c.balance])),
  });
  out[key] = { ...day, samples };
  // drop keys older than 60 days
  const cutoff = dateKeyOf(ts - 60 * 24 * 60 * 60 * 1000);
  for (const k of Object.keys(out)) if (k < cutoff) delete out[k];
  return out;
}

/**
 * Today's gross spend, estimated from balance drops between samples.
 * Returns null when there is not enough history to estimate.
 */
export function todaySpend(history, ts) {
  const day = history?.[dateKeyOf(ts)];
  const samples = Array.isArray(day?.samples) ? day.samples : [];
  if (samples.length < 2) return null;
  let spend = 0;
  for (let i = 1; i < samples.length; i += 1) {
    const prev = samples[i - 1]?.total;
    const cur = samples[i]?.total;
    if (typeof prev === 'number' && typeof cur === 'number' && cur < prev) spend += prev - cur;
  }
  return spend;
}

export function formatCredits(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  if (Math.abs(n) >= 10000) return (n / 1000).toFixed(1) + 'k';
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}
