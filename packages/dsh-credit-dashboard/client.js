/**
 * dsh-credit-dashboard · 浏览器半边
 *
 * 左侧活动栏注册一个仪表盘图标，点开后主工作区显示聚合面板：
 * Trae / WorkBuddy / Qoder 三家的余额、今日签到状态、账号池，以及
 * 由本地余额下降推算出的「今日消耗」（上游没有直接给当日消耗字段）。
 *
 * 卡片的样式由本插件提供，数据完全来自三家的同源 GET 接口：
 *   /plugins/<route>/usage            余额 / 签到 / 账号
 *   /plugins/<route>/account-credits  多账号余额补充
 *
 * 不 require 任何宿主 Client 包；工厂顶层无副作用。
 */
window.__ModuleLoader__.load({
  id: 'dsh-credit-dashboard',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useCallback, useRef } = React;

    const PANEL_ID = 'credit-dashboard';
    const STORAGE_KEY = 'dsh-credit-dashboard:history-v1';
    const REFRESH_MS = 5 * 60 * 1000;

    const PROVIDERS = [
      { id: 'trae', label: 'Trae', route: 'dsh-connect-trae' },
      { id: 'workbuddy', label: 'WorkBuddy', route: 'dsh-connect-workbuddy' },
      { id: 'qoder', label: 'Qoder', route: 'dsh-connect-qoder' },
    ];

    // ---------- data helpers (mirrors aggregate.js; keep in sync) ----------
    function asNumber(v) {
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

    function normalizeProvider(provider, usage, credits) {
      const base = {
        id: provider.id, label: provider.label, route: provider.route,
        error: null, signedIn: false, account: '', balance: null,
        checkedIn: null, streak: null, accounts: [],
      };
      if (!usage || typeof usage !== 'object') return { ...base, error: '无数据' };
      if (usage.error) return { ...base, error: String(usage.error) };
      if (usage.status !== 'signed-in') return { ...base, error: '未登录' };

      const c = usage.credits && typeof usage.credits === 'object' ? usage.credits : {};
      let balance;
      if (provider.id === 'trae') {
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

      const creditList = Array.isArray(credits)
        ? credits
        : Array.isArray(credits?.accounts) ? credits.accounts : [];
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
          balance: firstNumber(pool?.credits, extra?.credits, extra?.generalAvailable, a.credits),
        };
      });

      return { ...base, signedIn: true, account, balance, checkedIn, streak, accounts };
    }

    function dateKeyOf(ts) {
      const d = new Date(ts);
      const p = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
    }
    function recordSample(history, ts, cards) {
      const out = history && typeof history === 'object' ? { ...history } : {};
      const key = dateKeyOf(ts);
      const total = cards.reduce((sum, c) => sum + (c && typeof c.balance === 'number' ? c.balance : 0), 0);
      const day = out[key] && typeof out[key] === 'object' ? out[key] : { samples: [] };
      const samples = Array.isArray(day.samples) ? day.samples.slice(-287) : [];
      samples.push({ ts, total, per: Object.fromEntries(cards.filter(Boolean).map((c) => [c.id, c.balance])) });
      out[key] = { ...day, samples };
      const cutoff = dateKeyOf(ts - 60 * 24 * 60 * 60 * 1000);
      for (const k of Object.keys(out)) if (k < cutoff) delete out[k];
      return out;
    }
    function todaySpend(history, ts) {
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
    function formatCredits(n) {
      if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
      if (Math.abs(n) >= 10000) return (n / 1000).toFixed(1) + 'k';
      return Number.isInteger(n) ? String(n) : n.toFixed(1);
    }
    // ---------- /helpers ----------

    // ---------- styles ----------
    const css = `
.cdash{box-sizing:border-box;display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden;color:var(--dsw-alias-label-primary,#e6e6e6)}
.cdash *{box-sizing:border-box}
.cdash-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:20px 24px 10px}
.cdash-title{display:flex;flex-direction:column;gap:2px}
.cdash-title strong{font-size:18px;font-weight:650;line-height:24px}
.cdash-title span{font-size:12px;color:var(--dsw-alias-label-tertiary,#8b8f98)}
.cdash-summary{display:flex;flex-wrap:wrap;gap:10px;padding:8px 24px 14px}
.cdash-metric{flex:1;min-width:130px;padding:12px 14px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));border-radius:12px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.035))}
.cdash-metric-label{font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8f98)}
.cdash-metric-value{font-size:22px;font-weight:660;line-height:28px;margin-top:3px}
.cdash-metric-value small{font-size:12px;font-weight:400;color:var(--dsw-alias-label-tertiary,#8b8f98);margin-left:4px}
.cdash-metric-hint{font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8f98);margin-top:2px}
.cdash-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));border-radius:8px;background:var(--dsw-alias-bg-layer-3,rgba(255,255,255,.06));color:inherit;font:13px/1 inherit;cursor:pointer;white-space:nowrap}
.cdash-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.1))}
.cdash-btn:disabled{opacity:.5;cursor:default}
.cdash-body{flex:1;min-height:0;overflow:auto;padding:0 24px 28px}
.cdash-error{padding:8px 10px;margin-bottom:10px;border-radius:8px;background:rgba(239,114,114,.12);color:var(--dsw-alias-state-error-primary,#ef7272);font-size:12px}
.cdash-empty{padding:48px 12px;text-align:center;color:var(--dsw-alias-label-tertiary,#8b8f98);font-size:13px}
.cdash-card{padding:14px 16px;margin-bottom:12px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));border-radius:12px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.035))}
.cdash-card-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
.cdash-name{font-size:14px;font-weight:650;line-height:20px}
.cdash-badge{display:inline-flex;align-items:center;padding:1px 8px;border-radius:999px;font-size:11px;line-height:16px;background:var(--dsw-alias-bg-layer-3,rgba(255,255,255,.08));color:var(--dsw-alias-label-secondary,#b6bac2)}
.cdash-badge.yes{background:rgba(69,212,131,.14);color:#45d483}
.cdash-badge.no{background:rgba(210,153,34,.14);color:#d29922}
.cdash-badge.err{background:rgba(239,114,114,.14);color:var(--dsw-alias-state-error-primary,#ef7272)}
.cdash-metrics{display:flex;flex-wrap:wrap;gap:8px 24px;margin-top:10px}
.cdash-metrics .k{font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8f98)}
.cdash-metrics .v{font-size:15px;font-weight:600;margin-left:6px}
.cdash-accts{margin-top:10px;padding-top:8px;border-top:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.07));display:flex;flex-direction:column;gap:5px}
.cdash-acct{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--dsw-alias-label-secondary,#b6bac2)}
.cdash-dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-label-tertiary,#8b8f98);flex:none}
.cdash-dot.on{background:#45d483}
.cdash-dot.off{background:#d29922}
.cdash-acct .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cdash-acct .bl{font-variant-numeric:tabular-nums}
.cdash-foot{font-size:11px;line-height:1.6;color:var(--dsw-alias-label-tertiary,#8b8f98);margin-top:4px}
.cdash-spin{display:inline-block;width:12px;height:12px;border:2px solid var(--dsw-alias-border-l2,rgba(255,255,255,.2));border-top-color:var(--dsw-alias-state-business-primary,#4b7cff);border-radius:50%;animation:cdash-rot .8s linear infinite;vertical-align:-2px}
@keyframes cdash-rot{to{transform:rotate(360deg)}}
`;

    function Icon({ size = 20, active }) {
      return h('span', {
        'aria-hidden': true,
        style: {
          display: 'inline-flex', width: size, height: size, alignItems: 'center', justifyContent: 'center',
          color: active ? 'var(--dsw-alias-label-primary, currentColor)' : 'var(--dsw-alias-label-secondary, #8b8f98)',
        },
      }, h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
      },
        h('path', { d: 'M4 19V9M10 19V5M16 19v-7M22 19H2' }),
      ));
    }

    function CheckBadge({ value }) {
      if (value === true) return h('span', { className: 'cdash-badge yes' }, '已签到');
      if (value === false) return h('span', { className: 'cdash-badge no' }, '未签到');
      return h('span', { className: 'cdash-badge' }, '—');
    }

    function ProviderCard({ card }) {
      return h('div', { className: 'cdash-card' },
        h('div', { className: 'cdash-card-head' },
          h('span', { className: 'cdash-name' }, card.label),
          card.error
            ? h('span', { className: 'cdash-badge err' }, card.error)
            : h(CheckBadge, { value: card.checkedIn }),
        ),
        h('div', { className: 'cdash-metrics' },
          h('span', null, h('span', { className: 'k' }, '余额'), h('span', { className: 'v' }, formatCredits(card.balance))),
          card.streak !== null ? h('span', null, h('span', { className: 'k' }, '连续签到'), h('span', { className: 'v' }, card.streak + ' 天')) : null,
          card.account ? h('span', null, h('span', { className: 'k' }, '账号'), h('span', { className: 'v' }, card.account)) : null,
        ),
        card.accounts.length > 0
          ? h('div', { className: 'cdash-accts' }, card.accounts.map((a, i) =>
              h('div', { className: 'cdash-acct', key: a.name + ':' + i },
                h('span', {
                  className: 'cdash-dot ' + (a.checkedIn === true ? 'on' : a.checkedIn === false ? 'off' : ''),
                  title: a.checkedIn === true ? '今日已签到' : a.checkedIn === false ? '今日未签到' : '状态未知',
                }),
                h('span', { className: 'nm' }, a.name + (a.selected ? ' · 当前' : '')),
                h('span', { className: 'bl' }, formatCredits(a.balance)),
              )))
          : null,
      );
    }

    function Panel() {
      const [cards, setCards] = useState([]);
      const [history, setHistory] = useState(() => {
        try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {}; } catch { return {}; }
      });
      const [loading, setLoading] = useState(true);
      const [updatedAt, setUpdatedAt] = useState(null);
      const [error, setError] = useState('');
      const [busy, setBusy] = useState(false);
      const mounted = useRef(true);

      const refresh = useCallback(async () => {
        setBusy(true);
        setError('');
        const results = await Promise.all(PROVIDERS.map(async (p) => {
          try {
            const [uRes, cRes] = await Promise.all([
              fetch(`/plugins/${p.route}/usage`, { headers: { accept: 'application/json' } }),
              fetch(`/plugins/${p.route}/account-credits`, { headers: { accept: 'application/json' } }),
            ]);
            const usage = uRes.ok ? await uRes.json() : { error: 'HTTP ' + uRes.status };
            const credits = cRes.ok ? await cRes.json() : null;
            return normalizeProvider(p, usage, credits);
          } catch (e) {
            return {
              id: p.id, label: p.label, route: p.route, error: e?.message || String(e),
              signedIn: false, account: '', balance: null, checkedIn: null, streak: null, accounts: [],
            };
          }
        }));
        if (!mounted.current) return;
        setCards(results);
        const ts = Date.now();
        setHistory((prev) => {
          const next = recordSample(prev, ts, results);
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch {}
          return next;
        });
        setUpdatedAt(ts);
        setLoading(false);
        setBusy(false);
      }, []);

      useEffect(() => {
        mounted.current = true;
        refresh();
        const timer = setInterval(refresh, REFRESH_MS);
        return () => { mounted.current = false; clearInterval(timer); };
      }, [refresh]);

      const total = cards.reduce((sum, c) => sum + (typeof c.balance === 'number' ? c.balance : 0), 0);
      const hasTotal = cards.some((c) => typeof c.balance === 'number');
      const spend = todaySpend(history, updatedAt || Date.now());
      const checkedCount = cards.filter((c) => c.checkedIn === true).length;
      const timeStr = updatedAt
        ? new Date(updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
        : '—';

      return h('div', { className: 'cdash' },
        h('style', null, css),
        h('div', { className: 'cdash-head' },
          h('div', { className: 'cdash-title' },
            h('strong', null, '积分总览'),
            h('span', null, 'Trae · WorkBuddy · Qoder 一眼看完'),
          ),
          h('button', { className: 'cdash-btn', onClick: refresh, disabled: busy },
            busy ? h('span', { className: 'cdash-spin' }) : '↻ 刷新',
          ),
        ),
        h('div', { className: 'cdash-summary' },
          h('div', { className: 'cdash-metric' },
            h('div', { className: 'cdash-metric-label' }, '总余额'),
            h('div', { className: 'cdash-metric-value' }, hasTotal ? formatCredits(total) : '—'),
            h('div', { className: 'cdash-metric-hint' }, '三家当前账号余额合计'),
          ),
          h('div', { className: 'cdash-metric' },
            h('div', { className: 'cdash-metric-label' }, '今日签到'),
            h('div', { className: 'cdash-metric-value' }, checkedCount + ' / 3'),
            h('div', { className: 'cdash-metric-hint' }, '按当前账号计'),
          ),
          h('div', { className: 'cdash-metric' },
            h('div', { className: 'cdash-metric-label' }, '今日消耗（估）'),
            h('div', { className: 'cdash-metric-value' }, spend === null ? '—' : formatCredits(spend)),
            h('div', { className: 'cdash-metric-hint' }, '由余额下降推算'),
          ),
        ),
        h('div', { className: 'cdash-body' },
          error ? h('div', { className: 'cdash-error' }, error) : null,
          loading
            ? h('div', { className: 'cdash-empty' }, '加载中…')
            : cards.map((c) => h(ProviderCard, { key: c.id, card: c })),
          h('div', { className: 'cdash-foot' },
            '余额与签到来自各插件的 /usage 接口；今日消耗是本地按余额下降估算（上游未提供当日消耗字段），每 5 分钟自动刷新。最近更新 ' + timeStr,
          ),
        ),
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.effect(() => {
          const offPanel = ctx.slots.inject('main', () => ctx.slots.register({
            name: 'main',
            key: PANEL_ID,
            inject: () => ({}),
          }, Panel));
          const offIcon = ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 19,
            label: () => '积分总览',
          }, Icon));
          return () => { offPanel?.(); offIcon?.(); };
        }, 'dsh-credit-dashboard: panel + sidebar entry');
      },
    };
  },
});
