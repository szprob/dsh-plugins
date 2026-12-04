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
    const CACHE_KEY = 'dsh-credit-dashboard:cache-v2';

    // Setting-section id == the plugin's own entry id (what each connect
    // plugin registers under `settings.section`). WorkBuddy and Qoder serve
    // two regions (cn/global) from the same plugin via `?region=`.
    const PROVIDERS = [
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

    function normalizeProvider(provider, region, usage, credits) {
      const regionLabel = region.label || '';
      const base = {
        id: provider.id + (region.key === 'global' ? '-global' : ''),
        label: provider.label + (regionLabel ? ' · ' + regionLabel : ''),
        route: provider.route,
        region: region.key,
        settingsId: provider.settingsId,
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
.cdash-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 20px 6px}
.cdash-title{display:flex;flex-direction:column;gap:1px}
.cdash-title strong{font-size:18px;font-weight:650;line-height:23px}
.cdash-title span{font-size:12px;color:var(--dsw-alias-label-tertiary,#8b8f98)}
.cdash-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:34px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));border-radius:8px;background:var(--dsw-alias-bg-layer-3,rgba(255,255,255,.06));color:inherit;font:13px/1 inherit;cursor:pointer;white-space:nowrap}
.cdash-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.1))}
.cdash-btn:disabled{opacity:.5;cursor:default}
.cdash-body{flex:1;min-height:0;overflow:auto;padding:0 12px 12px}
.cdash-error{padding:7px 10px;margin:0 4px 8px;border-radius:8px;background:rgba(239,114,114,.12);color:var(--dsw-alias-state-error-primary,#ef7272);font-size:13px}
.cdash-empty{padding:40px 12px;text-align:center;color:var(--dsw-alias-label-tertiary,#8b8f98);font-size:14px}
.cdash-card{margin:0 4px 9px;padding:12px 13px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));border-radius:11px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.035))}
.cdash-card-top{display:flex;align-items:center;gap:10px}
.cdash-brand{width:34px;height:34px;flex:none;display:flex;align-items:center;justify-content:center;border-radius:10px;font-size:16px;font-weight:700;line-height:1}
.cdash-id{flex:1;min-width:0;display:flex;align-items:baseline;gap:8px}
.cdash-name{font-size:15px;font-weight:650;line-height:20px}
.cdash-account{font-size:12px;color:var(--dsw-alias-label-tertiary,#8b8f98);white-space:nowrap}
.cdash-badge{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font-size:12px;line-height:16px;white-space:nowrap;background:var(--dsw-alias-bg-layer-3,rgba(255,255,255,.08));color:var(--dsw-alias-label-secondary,#b6bac2)}
.cdash-badge.err{background:rgba(239,114,114,.14);color:var(--dsw-alias-state-error-primary,#ef7272)}
.cdash-setbtn{flex:none;display:inline-flex;align-items:center;justify-content:center;gap:4px;height:32px;padding:0 11px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));border-radius:8px;background:var(--dsw-alias-bg-layer-3,rgba(255,255,255,.06));color:var(--dsw-alias-label-secondary,#b6bac2);font:13px/1 inherit;cursor:pointer;white-space:nowrap}
.cdash-setbtn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.12));color:var(--dsw-alias-label-primary,#e6e6e6)}
.cdash-accts{margin-top:9px;padding-top:7px;border-top:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.07));display:flex;flex-direction:column;gap:3px}
.cdash-acct{display:flex;align-items:center;gap:10px;min-height:30px;padding:4px 9px;border-radius:7px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.02));font-size:13px;color:var(--dsw-alias-label-secondary,#b6bac2)}
.cdash-acct-spacer{flex:1;min-width:8px}
.cdash-acct.current{background:rgba(75,124,255,.1);border:.5px solid rgba(75,124,255,.28)}
.cdash-dot{width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-label-tertiary,#8b8f98);flex:none}
.cdash-dot.on{background:#45d483}
.cdash-dot.off{background:#d29922}
.cdash-acct .nm{flex:0 1 auto;min-width:0;max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary,#e6e6e6)}
.cdash-tag{display:inline-flex;align-items:center;padding:0 6px;margin-left:6px;border-radius:4px;font-size:11px;line-height:15px;background:rgba(75,124,255,.22);color:#9db8ff;vertical-align:1px}
.cdash-state{flex:none;font-size:12px;white-space:nowrap}
.cdash-state.on{color:#45d483}
.cdash-state.off{color:#d29922}
.cdash-state.unknown{color:var(--dsw-alias-label-tertiary,#8b8f98)}
.cdash-bl{font-variant-numeric:tabular-nums;font-weight:600;font-size:14px;color:var(--dsw-alias-label-primary,#e6e6e6);min-width:56px;text-align:right}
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

    function stateLabel(v) {
      if (v === true) return { cls: 'on', text: '已签到' };
      if (v === false) return { cls: 'off', text: '未签到' };
      return { cls: 'unknown', text: '—' };
    }

    function ProviderCard({ card, onOpenSettings }) {
      const brand = BRAND[card.id] || { color: '#888', soft: 'rgba(136,136,136,.16)', initial: '?' };
      return h('div', { className: 'cdash-card' },
        h('div', { className: 'cdash-card-top' },
          h('span', { className: 'cdash-brand', style: { background: brand.soft, color: brand.color } }, brand.initial),
          h('div', { className: 'cdash-id' },
            h('span', { className: 'cdash-name' }, card.label),
            card.streak !== null ? h('span', { className: 'cdash-account' }, '连续 ' + card.streak + ' 天') : null,
          ),
          card.error
            ? h('span', { className: 'cdash-badge err' }, card.error)
            : null,
          h('button', {
            className: 'cdash-setbtn',
            onClick: () => onOpenSettings(card.settingsId),
            title: '打开 ' + card.label + ' 的设置',
          }, '⚙ 设置'),
        ),
        card.accounts.length > 0
          ? h('div', { className: 'cdash-accts' },
              card.accounts.map((a, i) => {
                const st = stateLabel(a.checkedIn);
                return h('div', {
                  className: 'cdash-acct' + (a.selected ? ' current' : ''),
                  key: a.name + ':' + i,
                },
                  h('span', { className: 'cdash-dot ' + (st.cls === 'unknown' ? '' : st.cls) }),
                  h('span', { className: 'nm' },
                    a.name,
                    a.selected ? h('span', { className: 'cdash-tag' }, '当前') : null,
                  ),
                  h('span', { className: 'cdash-acct-spacer' }),
                  h('span', { className: 'cdash-state ' + st.cls }, st.text),
                  h('span', { className: 'cdash-bl' }, formatCredits(a.balance)),
                );
              }))
          : card.signedIn
            ? h('div', { className: 'cdash-accts' },
                h('div', { className: 'cdash-acct' },
                  h('span', { className: 'nm' }, card.account || '当前账号'),
                  h('span', { className: 'cdash-bl' }, formatCredits(card.balance)),
                ))
            : null,
      );
    }

    function readCache() {
      try {
        const raw = localStorage.getItem(CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || !Array.isArray(parsed.cards) || !Number.isFinite(parsed.at)) return null;
        if (Date.now() - parsed.at > 6 * 60 * 60 * 1000) return null; // stale after 6h
        return parsed;
      } catch { return null; }
    }

    function Panel({ openSettings }) {
      const initial = readCache();
      const [cards, setCards] = useState(() => initial?.cards || []);
      const [updatedAt, setUpdatedAt] = useState(() => initial?.at || null);
      const [loading, setLoading] = useState(() => initial === null);
      const [error, setError] = useState('');
      const [busy, setBusy] = useState(false);
      const mounted = useRef(true);

      const refresh = useCallback(async () => {
        setBusy(true);
        setError('');
        const tasks = [];
        for (const p of PROVIDERS) {
          for (const region of p.regions) {
            tasks.push({ provider: p, region });
          }
        }
        const results = (await Promise.all(tasks.map(async ({ provider: p, region }) => {
          try {
            const q = `?region=${region.key}`;
            const uRes = await fetch(`/plugins/${p.route}/usage${q}`, { headers: { accept: 'application/json' } });
            const usage = uRes.ok ? await uRes.json() : { error: 'HTTP ' + uRes.status };
            // Skip regions the plugin doesn't support (e.g. Trae global returns
            // an empty status rather than 'signed-in').
            if (usage?.status !== 'signed-in' && !usage?.error) return null;
            let credits = null;
            try {
              const cRes = await fetch(`/plugins/${p.route}/account-credits${q}`, { headers: { accept: 'application/json' } });
              if (cRes.ok) credits = await cRes.json();
            } catch {}
            return normalizeProvider(p, region, usage, credits);
          } catch (e) {
            return {
              id: p.id + (region.key === 'global' ? '-global' : ''),
              label: p.label + (region.label ? ' · ' + region.label : ''),
              route: p.route, region: region.key, settingsId: p.settingsId,
              error: e?.message || String(e),
              signedIn: false, account: '', balance: null, checkedIn: null, streak: null, accounts: [],
            };
          }
        }))).filter(Boolean);
        if (!mounted.current) return;
        const ts = Date.now();
        setCards(results);
        setUpdatedAt(ts);
        setLoading(false);
        setBusy(false);
        try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: ts, cards: results })); } catch {}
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
            h('span', null, '更新 ' + timeStr + ' · 每 5 分钟自动刷新'),
          ),
          h('button', {
            className: 'cdash-btn', onClick: refresh, disabled: busy,
            title: '立即刷新（每 5 分钟自动刷新）',
          }, busy ? h('span', { className: 'cdash-spin' }) : '↻ 刷新'),
        ),
        h('div', { className: 'cdash-body' },
          error ? h('div', { className: 'cdash-error' }, error) : null,
          loading
            ? h('div', { className: 'cdash-empty' }, '加载中…')
            : cards.map((c) => h(ProviderCard, {
                key: c.id, card: c,
                onOpenSettings: (id) => openSettings?.(id),
              })),
        ),
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        /**
         * Open a connect plugin's Settings section by id. The settings shell
         * publishes its state as a store seat on `sidebar.settings`; reading
         * it on each press (not at apply time) avoids depending on bundle
         * apply order. Falls back to opening the shell's default section if
         * the seat predates `openSection`.
         */
        const openSettings = (sectionId) => {
          const slots = ctx.slots;
          if (!slots || typeof slots.entries !== 'function') return false;
          let seat;
          try { seat = slots.entries('sidebar.settings')[0]?.store; } catch { return false; }
          if (!seat || typeof seat !== 'object' || typeof seat.create !== 'function') return false;
          try {
            const instance = seat.create();
            const openSection = instance?.actions?.openSection;
            if (typeof openSection === 'function') { openSection(sectionId); return true; }
            const open = instance?.actions?.open;
            if (typeof open === 'function') { open(); return true; }
          } catch {}
          return false;
        };

        ctx.effect(() => {
          const offPanel = ctx.slots.inject('main', () => ctx.slots.register({
            name: 'main',
            key: PANEL_ID,
            inject: () => ({ openSettings }),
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
