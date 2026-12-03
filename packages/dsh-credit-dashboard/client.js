/**
 * dsh-credit-dashboard · 浏览器半边
 *
 * 左侧活动栏注册一个仪表盘图标，点开后主工作区以列表形式展示
 * Trae / WorkBuddy / Qoder 三家的账号、余额与今日签到状态。
 *
 * 数据来自三家 connect 插件的同源 GET 接口：
 *   /plugins/<route>/usage            余额 / 签到 / 账号
 *   /plugins/<route>/account-credits  多账号余额补充
 * 只读，不触发签到、不改配置；每 5 分钟自动刷新。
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
    const REFRESH_MS = 5 * 60 * 1000;

    const PROVIDERS = [
      { id: 'trae', label: 'Trae', route: 'dsh-connect-trae' },
      { id: 'workbuddy', label: 'WorkBuddy', route: 'dsh-connect-workbuddy' },
      { id: 'qoder', label: 'Qoder', route: 'dsh-connect-qoder' },
    ];
    const BRAND = {
      trae: { color: '#8b6cff', soft: 'rgba(139,108,255,.16)', initial: 'T' },
      workbuddy: { color: '#4b9bff', soft: 'rgba(75,155,255,.16)', initial: 'W' },
      qoder: { color: '#00b8a9', soft: 'rgba(0,184,169,.16)', initial: 'Q' },
    };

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
.cdash-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:20px 24px 8px}
.cdash-title{display:flex;flex-direction:column;gap:2px}
.cdash-title strong{font-size:18px;font-weight:650;line-height:24px}
.cdash-title span{font-size:12px;color:var(--dsw-alias-label-tertiary,#8b8f98)}
.cdash-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));border-radius:8px;background:var(--dsw-alias-bg-layer-3,rgba(255,255,255,.06));color:inherit;font:13px/1 inherit;cursor:pointer;white-space:nowrap}
.cdash-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.1))}
.cdash-btn:disabled{opacity:.5;cursor:default}
.cdash-meta{padding:4px 24px 12px;font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8f98)}
.cdash-body{flex:1;min-height:0;overflow:auto;padding:0 18px 28px}
.cdash-error{padding:8px 10px;margin:0 6px 10px;border-radius:8px;background:rgba(239,114,114,.12);color:var(--dsw-alias-state-error-primary,#ef7272);font-size:12px}
.cdash-empty{padding:48px 12px;text-align:center;color:var(--dsw-alias-label-tertiary,#8b8f98);font-size:13px}
.cdash-card{margin:0 6px 12px;padding:15px 16px 14px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));border-radius:14px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.035))}
.cdash-card-top{display:flex;align-items:center;gap:11px}
.cdash-brand{width:38px;height:38px;flex:none;display:flex;align-items:center;justify-content:center;border-radius:11px;font-size:17px;font-weight:700;line-height:1}
.cdash-id{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
.cdash-name{font-size:15px;font-weight:650;line-height:20px}
.cdash-account{font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8f98);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cdash-badge{display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:999px;font-size:11px;line-height:16px;white-space:nowrap;background:var(--dsw-alias-bg-layer-3,rgba(255,255,255,.08));color:var(--dsw-alias-label-secondary,#b6bac2)}
.cdash-badge.yes{background:rgba(69,212,131,.14);color:#45d483}
.cdash-badge.no{background:rgba(210,153,34,.14);color:#d29922}
.cdash-badge.err{background:rgba(239,114,114,.14);color:var(--dsw-alias-state-error-primary,#ef7272)}
.cdash-stats{display:flex;gap:28px;margin-top:14px;padding-top:12px;border-top:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.07))}
.cdash-stat{min-width:0}
.cdash-stat-label{font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8f98)}
.cdash-stat-value{font-size:19px;font-weight:650;line-height:26px;margin-top:1px;font-variant-numeric:tabular-nums}
.cdash-accts{margin-top:12px;padding-top:10px;border-top:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.07));display:flex;flex-direction:column;gap:7px}
.cdash-accts-label{font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8f98);margin-bottom:1px}
.cdash-acct{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--dsw-alias-label-secondary,#b6bac2)}
.cdash-dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-label-tertiary,#8b8f98);flex:none}
.cdash-dot.on{background:#45d483}
.cdash-dot.off{background:#d29922}
.cdash-acct .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cdash-acct .nm em{font-style:normal;color:var(--dsw-alias-label-tertiary,#8b8f98);font-size:11px}
.cdash-acct .bl{font-variant-numeric:tabular-nums}
.cdash-foot{margin:2px 6px 0;font-size:11px;line-height:1.6;color:var(--dsw-alias-label-tertiary,#8b8f98)}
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
      if (value === true) return h('span', { className: 'cdash-badge yes' }, '✓ 已签到');
      if (value === false) return h('span', { className: 'cdash-badge no' }, '未签到');
      return h('span', { className: 'cdash-badge' }, '—');
    }

    function ProviderCard({ card }) {
      const brand = BRAND[card.id] || { color: '#888', soft: 'rgba(136,136,136,.16)', initial: '?' };
      const others = card.accounts.filter((a) => !a.selected);
      return h('div', { className: 'cdash-card' },
        h('div', { className: 'cdash-card-top' },
          h('span', { className: 'cdash-brand', style: { background: brand.soft, color: brand.color } }, brand.initial),
          h('div', { className: 'cdash-id' },
            h('span', { className: 'cdash-name' }, card.label),
            card.account ? h('span', { className: 'cdash-account' }, card.account) : null,
          ),
          card.error
            ? h('span', { className: 'cdash-badge err' }, card.error)
            : h(CheckBadge, { value: card.checkedIn }),
        ),
        card.signedIn
          ? h('div', { className: 'cdash-stats' },
              h('div', { className: 'cdash-stat' },
                h('div', { className: 'cdash-stat-label' }, '可用余额'),
                h('div', { className: 'cdash-stat-value' }, formatCredits(card.balance)),
              ),
              card.streak !== null
                ? h('div', { className: 'cdash-stat' },
                    h('div', { className: 'cdash-stat-label' }, '连续签到'),
                    h('div', { className: 'cdash-stat-value' }, card.streak + ' 天'),
                  )
                : null,
            )
          : null,
        others.length > 0
          ? h('div', { className: 'cdash-accts' },
              h('div', { className: 'cdash-accts-label' }, '其他账号'),
              others.map((a, i) =>
                h('div', { className: 'cdash-acct', key: a.name + ':' + i },
                  h('span', {
                    className: 'cdash-dot ' + (a.checkedIn === true ? 'on' : a.checkedIn === false ? 'off' : ''),
                    title: a.checkedIn === true ? '今日已签到' : a.checkedIn === false ? '今日未签到' : '状态未知',
                  }),
                  h('span', { className: 'nm' }, a.name),
                  h('span', { className: 'bl' }, formatCredits(a.balance)),
                )))
          : null,
      );
    }

    function Panel() {
      const [cards, setCards] = useState([]);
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
        setUpdatedAt(Date.now());
        setLoading(false);
        setBusy(false);
      }, []);

      useEffect(() => {
        mounted.current = true;
        refresh();
        const timer = setInterval(refresh, REFRESH_MS);
        return () => { mounted.current = false; clearInterval(timer); };
      }, [refresh]);

      const timeStr = updatedAt
        ? new Date(updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
        : '—';

      return h('div', { className: 'cdash' },
        h('style', null, css),
        h('div', { className: 'cdash-head' },
          h('div', { className: 'cdash-title' },
            h('strong', null, '积分总览'),
            h('span', null, 'Trae · WorkBuddy · Qoder'),
          ),
          h('button', { className: 'cdash-btn', onClick: refresh, disabled: busy },
            busy ? h('span', { className: 'cdash-spin' }) : '↻ 刷新',
          ),
        ),
        h('div', { className: 'cdash-meta' }, '最近更新 ' + timeStr + ' · 每 5 分钟自动刷新'),
        h('div', { className: 'cdash-body' },
          error ? h('div', { className: 'cdash-error' }, error) : null,
          loading
            ? h('div', { className: 'cdash-empty' }, '加载中…')
            : cards.map((c) => h(ProviderCard, { key: c.id, card: c })),
        ),
        h('div', { className: 'cdash-foot' }, '余额与签到来自各插件的 /usage 接口，只读。'),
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
