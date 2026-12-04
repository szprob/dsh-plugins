/**
 * dsh-credit-dashboard · pure data helpers
 *
 * No DOM / browser / DSH dependency: Node can import this file directly for
 * unit tests. client.js keeps an inlined copy of the same functions so the
 * browser half stays self-contained — when editing here, keep client.js in sync.
 */

export const PROVIDERS = Object.freeze([
  {
    id: 'trae', label: 'Trae', route: 'dsh-connect-trae', settingsId: 'dsh-connect-trae',
    regions: [{ key: 'cn', label: '' }],
  },
  {
    id: 'workbuddy', label: 'WorkBuddy', route: 'dsh-connect-workbuddy', settingsId: 'dsh-connect-workbuddy',
    regions: [{ key: 'cn', label: '' }, { key: 'global', label: '海外版' }],
  },
  {
    id: 'qoder', label: 'Qoder', route: 'dsh-connect-qoder', settingsId: 'dsh-connect-qoder',
    regions: [{ key: 'cn', label: '' }, { key: 'global', label: '海外版' }],
  },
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
export function normalizeProvider(provider, region, usage, credits) {
  const base = {
    id: provider.id + (region.key === 'global' ? '-global' : ''),
    label: provider.label + (region.label ? ' · ' + region.label : ''),
    region: region.key,
    settingsId: provider.settingsId,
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

export function formatCredits(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
  if (Math.abs(n) >= 10000) return (n / 1000).toFixed(1) + 'k';
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}
