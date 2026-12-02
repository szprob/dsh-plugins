/**
 * dsh-live-subtitles · Client half
 *
 * Subtitle panel rendered in the shell.overlay layer only while opened via the
 * left sidebar footer button. Shows original text + Chinese translation with
 * drag-to-move, minimize, X close and Ctrl/Cmd+Shift+S hotkey. No floating
 * launcher sits on screen by default. Reads subtitle events from Host SSE.
 */
window.__ModuleLoader__.load({
  id: 'dsh-live-subtitles',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useCallback } = React;

    const SSE_ROUTE = 'live-subtitles/events';
    const RPC_CHANNEL = '/live-subtitles';
    const HOTKEY = 'live-subtitles:open';

    const css = `
.lsub-overlay{position:absolute;inset:0;pointer-events:none;z-index:40}
.lsub-sidebar-entry{box-sizing:border-box;flex:none;width:36px;min-width:36px;display:block;margin:4px 2px}
.lsub-sidebar-entry.isWide{flex:0 1 auto;width:fit-content;min-width:36px;max-width:100%;height:42px}
.lsub-sidebar-btn{box-sizing:border-box;width:36px;height:36px;min-height:36px;display:flex;align-items:center;justify-content:center;gap:0;padding:0;border:0;border-radius:var(--dsw-radius-md,12px);background:transparent;color:var(--dsw-alias-label-secondary,#b6bac2);cursor:pointer}
.lsub-sidebar-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.1));color:var(--dsw-alias-label-primary,#e6e6e6)}
.lsub-sidebar-entry.isWide .lsub-sidebar-btn{width:auto;max-width:100%;min-width:0;height:42px;justify-content:flex-start;gap:var(--dsh-sidebar-label-gap,6px);padding:0 calc(var(--dsh-sidebar-row-padding,12px) - var(--dsh-sidebar-paint-inset,3px));border-inline:var(--dsh-sidebar-paint-inset,3px) solid transparent;background-clip:padding-box;font:inherit;font-size:14px;line-height:22px;text-align:start}
.lsub-sidebar-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.lsub-sidebar-dot{width:8px;height:8px;border-radius:50%;background:#ef7272;box-shadow:0 0 8px #ef7272;flex:none}
.lsub-sidebar-dot.on{background:#45d483;box-shadow:0 0 8px #45d483}
.lsub-sidebar-entry.isActive .lsub-sidebar-btn{color:var(--dsw-alias-brand-primary,#4b7cff)}
.lsub-panel{position:absolute;right:20px;bottom:70px;width:420px;max-width:calc(100vw - 40px);max-height:min(60vh,520px);display:flex;flex-direction:column;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));border-radius:14px;background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-2,rgba(24,24,28,.96)));color:var(--dsw-alias-label-primary,#e6e6e6);box-shadow:0 12px 40px rgba(0,0,0,.45);pointer-events:auto;overflow:hidden;backdrop-filter:blur(10px)}
.lsub-head{display:flex;align-items:center;gap:10px;padding:10px 12px;border-bottom:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));cursor:move;user-select:none}
.lsub-grip{display:flex;flex-direction:column;gap:3px;opacity:.5}
.lsub-grip i{display:block;width:12px;height:1.5px;background:currentColor}
.lsub-title{display:flex;flex-direction:column;gap:1px;flex:1;min-width:0}
.lsub-title strong{font-size:13px;font-weight:650;line-height:17px}
.lsub-title span{font-size:11px;color:var(--dsw-alias-label-tertiary,#8b8f98)}
.lsub-state{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:10px;font-size:11px;background:var(--dsw-alias-bg-layer-3,rgba(255,255,255,.06));color:var(--dsw-alias-label-secondary,#b6bac2)}
.lsub-state i{width:6px;height:6px;border-radius:50%;background:currentColor}
.lsub-state.on{color:#45d483}
.lsub-state.starting{color:#d29922}
.lsub-state.error{color:#ef7272}
.lsub-ctl{display:flex;align-items:center;gap:4px}
.lsub-ibtn{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary,#b6bac2);font:15px/1 inherit;cursor:pointer}
.lsub-ibtn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.1));color:var(--dsw-alias-label-primary,#e6e6e6)}
.lsub-mini .lsub-body,.lsub-mini .lsub-foot{display:none}
.lsub-body{flex:1;min-height:90px;overflow:auto;padding:10px 12px;display:flex;flex-direction:column;gap:8px}
.lsub-empty{padding:24px 8px;text-align:center;color:var(--dsw-alias-label-tertiary,#8b8f98);font-size:12px;line-height:1.6}
.lsub-item{padding:8px 10px;border-radius:9px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.025));border-left:2px solid var(--dsw-alias-state-business-primary,#4b7cff)}
.lsub-item.partial{opacity:.78;border-left-style:dashed}
.lsub-orig{font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary,#b6bac2);word-break:break-word;white-space:pre-wrap}
.lsub-trans{margin-top:4px;font-size:14px;line-height:1.6;font-weight:550;color:var(--dsw-alias-label-primary,#e6e6e6);word-break:break-word;white-space:pre-wrap}
.lsub-lang{display:inline-block;margin-right:6px;padding:0 5px;border-radius:5px;background:var(--dsw-alias-bg-layer-3,rgba(255,255,255,.08));font-size:10px;color:var(--dsw-alias-label-tertiary,#8b8f98)}
.lsub-foot{display:flex;align-items:center;gap:8px;padding:8px 12px;border-top:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1))}
.lsub-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:28px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));border-radius:8px;background:var(--dsw-alias-bg-layer-3,rgba(255,255,255,.05));color:inherit;font:12px/1 inherit;cursor:pointer}
.lsub-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.1))}
.lsub-btn.primary{background:var(--dsw-alias-state-business-primary,#4b7cff);border-color:transparent;color:#fff}
.lsub-hint{margin-left:auto;font-size:10px;color:var(--dsw-alias-label-tertiary,#8b8f98)}
.lsub-err{margin:8px 12px;padding:8px 10px;border-radius:8px;background:rgba(239,114,114,.12);color:var(--dsw-alias-state-error-primary,#ef7272);font-size:11px;line-height:1.5}
.lsub-detail{margin:0 12px 4px;font-size:11px;line-height:1.5;color:var(--dsw-alias-label-tertiary,#8b8f98)}
.lsub-btn:disabled{opacity:.5;cursor:default}
`;

    function Icon({ size = 18, on }) {
      return h('span', {
        'aria-hidden': true,
        style: { display: 'inline-flex', width: size, height: size, alignItems: 'center', justifyContent: 'center' },
      }, h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round',
      },
        h('rect', { x: 2, y: 5, width: 20, height: 14, rx: 3 }),
        h('path', { d: 'M7 10h6M7 14h10' }),
        h('circle', { cx: 18, cy: 10, r: 1, fill: on ? '#45d483' : 'currentColor', stroke: 'none' }),
      ));
    }

    function useSubtitleStream(call, onEvent) {
      const handlerRef = useRef(onEvent);
      handlerRef.current = onEvent;

      useEffect(() => {
        const controller = new AbortController();
        let active = true;

        const connect = async () => {
          while (active) {
            try {
              const transport = globalThis.__DSH_TRANSPORT__;
              const fetchFn = transport?.fetch ?? globalThis.fetch.bind(globalThis);
              const res = await fetchFn(SSE_ROUTE, {
                method: 'GET',
                headers: { accept: 'text/event-stream' },
                signal: controller.signal,
              });
              if (!res.ok || res.body === null) throw new Error(`SSE ${res.status}`);
              const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
              let buf = '';
              while (active) {
                const { done, value } = await reader.read();
                if (done) break;
                buf += value;
                let nl;
                while ((nl = buf.indexOf('\n\n')) >= 0) {
                  const frame = buf.slice(0, nl);
                  buf = buf.slice(nl + 2);
                  const dataLine = frame.split('\n').find((l) => l.startsWith('data:'));
                  if (!dataLine) continue;
                  try { handlerRef.current(JSON.parse(dataLine.slice(5).trim())); }
                  catch { /* ignore malformed frame */ }
                }
              }
            } catch (err) {
              if (!active || controller.signal.aborted) return;
            }
            if (active) await new Promise((r) => setTimeout(r, 1500)); // reconnect
          }
        };
        connect();
        return () => { active = false; controller.abort(); };
      }, [call]);
    }

    function Panel(props) {
      const { call, open, onClose, t, state, setState, segments, setSegments, error, setError } = props;
      const [mini, setMini] = useState(false);
      const [pos, setPos] = useState(null); // {left, top} or null = default (bottom-right)
      const dragRef = useRef(null);
      const bodyRef = useRef(null);
      const panelRef = useRef(null);

      const doStart = async () => {
        setError('');
        try {
          await call('start', {});
          setState({ state: 'starting', detail: t('panel.starting') });
        } catch (err) { setError(err.message); }
      };
      const doStop = async () => {
        setError('');
        try {
          await call('stop', {});
          setState({ state: 'stopped', detail: t('panel.stopped') });
        } catch (err) { setError(err.message); }
      };
      const doClear = async () => {
        try { await call('clear', {}); setSegments([]); }
        catch (err) { setError(err.message); }
      };

      useEffect(() => () => {
        // Cancel any in-flight drag on unmount.
        dragRef.current = null;
      }, []);

      const onDragStart = (e) => {
        if (e.button !== 0 || panelRef.current === null) return;
        const rect = panelRef.current.getBoundingClientRect();
        dragRef.current = { x: e.clientX, y: e.clientY, left: rect.left, top: rect.top };
        const move = (ev) => {
          const d = dragRef.current;
          if (!d) return;
          const left = Math.max(4, Math.min(window.innerWidth - rect.width - 4, d.left + ev.clientX - d.x));
          const top = Math.max(4, Math.min(window.innerHeight - Math.min(rect.height, 80), d.top + ev.clientY - d.y));
          setPos({ left, top });
        };
        const up = () => {
          dragRef.current = null;
          window.removeEventListener('mousemove', move);
          window.removeEventListener('mouseup', up);
        };
        window.addEventListener('mousemove', move);
        window.addEventListener('mouseup', up);
      };

      const running = state.state === 'running';
      const starting = state.state === 'starting';
      const stateText = running ? t('panel.running')
        : starting ? t('panel.starting')
        : state.state === 'error' ? t('panel.error')
        : t('panel.stopped');
      const stateClass = running ? 'on' : starting ? 'starting'
        : state.state === 'error' ? 'error' : '';

      if (!open) return null;

      const panelStyle = pos
        ? { left: pos.left, top: pos.top, right: 'auto', bottom: 'auto' }
        : undefined;
      const detailLine = state.detail && state.detail !== stateText ? state.detail : '';

      return h('div', {
        ref: panelRef,
        className: 'lsub-panel' + (mini ? ' lsub-mini' : ''),
        style: panelStyle,
      },
        h('div', { className: 'lsub-head', onMouseDown: onDragStart },
          h('span', { className: 'lsub-grip', 'aria-hidden': true }, h('i'), h('i'), h('i')),
          h('span', { className: 'lsub-title' },
            h('strong', null, t('panel.title')),
            h('span', null, t('panel.subtitle')),
          ),
          h('span', { className: `lsub-state ${stateClass}` }, h('i'), stateText),
          h('span', { className: 'lsub-ctl' },
            h('button', {
              className: 'lsub-ibtn', 'aria-label': mini ? t('panel.expand') : t('panel.minimize'),
              title: mini ? t('panel.expand') : t('panel.minimize'),
              onClick: () => setMini((m) => !m),
            }, mini ? '▢' : '—'),
            h('button', {
              className: 'lsub-ibtn', 'aria-label': t('panel.close'),
              title: t('panel.close'), onClick: onClose,
            }, '✕'),
          ),
        ),
        error ? h('div', { className: 'lsub-err' }, error) : null,
        detailLine ? h('div', { className: 'lsub-detail' }, detailLine) : null,
        h('div', { className: 'lsub-body', ref: bodyRef },
          segments.length === 0
            ? h('div', { className: 'lsub-empty' }, t('panel.empty'))
            : segments.map((seg) => h('div', {
                key: `${seg.id}-${seg.final}`,
                className: 'lsub-item' + (seg.final ? '' : ' partial'),
              },
                h('div', { className: 'lsub-orig' },
                  h('span', { className: 'lsub-lang' }, (seg.lang || '?').toUpperCase()),
                  seg.original,
                ),
                seg.translation ? h('div', { className: 'lsub-trans' }, seg.translation) : null,
              )),
        ),
        h('div', { className: 'lsub-foot' },
          running
            ? h('button', { className: 'lsub-btn', onClick: doStop }, '⏹ ' + t('panel.stop'))
            : h('button', {
                className: 'lsub-btn primary', onClick: doStart, disabled: starting,
              }, starting ? t('panel.starting') : '▶ ' + t('panel.start')),
          h('button', { className: 'lsub-btn', onClick: doClear }, t('panel.clear')),
          h('span', { className: 'lsub-hint' }, t('panel.hotkey')),
        ),
      );
    }

    // Shared view state: lives in the apply closure so the sidebar entry and the
    // overlay panel are two views of the same open flag / live status.
    function createViewState(call) {
      const listeners = new Set();
      const view = {
        open: false,
        state: { state: 'stopped', detail: '' },
        segments: [],
        error: '',
      };
      const emit = () => { for (const fn of listeners) fn(); };
      const set = (patch) => { Object.assign(view, patch); emit(); };
      const useView = () => {
        const [, force] = useState(0);
        useEffect(() => {
          const fn = () => force((n) => n + 1);
          listeners.add(fn);
          return () => { listeners.delete(fn); };
        }, []);
        return view;
      };
      const handleEvent = (ev) => {
        if (ev.type === 'status') {
          set({ state: { state: ev.state, detail: ev.detail ?? '' } });
        } else if (ev.type === 'snapshot') {
          const patch = {};
          if (ev.status) patch.state = ev.status;
          if (ev.segments) patch.segments = ev.segments.slice(0, 30);
          set(patch);
        } else if (ev.type === 'error') {
          set({ error: ev.message ?? '' });
        } else if (ev.type === 'cleared') {
          set({ segments: [] });
        } else if (ev.type === 'segment') {
          const seg = ev.segment;
          set({ segments: (() => {
            const withoutPartial = view.segments.filter((s) => s.final || s.id !== -1);
            if (seg.final) {
              const idx = withoutPartial.findIndex((s) => s.id === seg.id);
              if (idx >= 0) {
                const next = withoutPartial.slice();
                next[idx] = seg;
                return next;
              }
            }
            return [seg, ...withoutPartial].slice(0, 30);
          })() });
        }
      };
      return { view, useView, set, handleEvent };
    }

    function useSubtitleBridge(store, call) {
      useSubtitleStream(call, store.handleEvent);
      useEffect(() => {
        const onKey = (e) => {
          const target = e.target;
          if (target instanceof HTMLElement) {
            const tag = target.tagName.toLowerCase();
            if (tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable) return;
          }
          if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === 's' || e.key === 'S')) {
            e.preventDefault();
            store.set({ open: !store.view.open });
          }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
      }, [store]);
    }

    // Bridge is always mounted (the overlay root renders even while the panel is
    // closed), so the SSE stream and hotkey stay live without any floating UI.
    function OverlayBridge({ store, call }) {
      useSubtitleBridge(store, call);
      return null;
    }

    function SidebarEntry({ store, t, wide }) {
      const view = store.useView();
      const live = view.state.state === 'running';
      return h('div', {
        className: 'lsub-sidebar-entry' + (wide ? ' isWide' : '') + (view.open ? ' isActive' : ''),
      }, h('button', {
        type: 'button',
        className: 'lsub-sidebar-btn',
        title: live ? t('panel.listeningHint') : t('panel.title'),
        'aria-label': t('panel.title'),
        'aria-pressed': view.open ? 'true' : 'false',
        onClick: () => store.set({ open: !view.open }),
      },
        h('span', { className: 'lsub-sidebar-dot' + (live ? ' on' : '') }),
        h(Icon, { on: live, size: wide ? 16 : 18 }),
        wide ? h('span', { className: 'lsub-sidebar-label' }, t('panel.title')) : null,
      ));
    }

    function Overlay(props) {
      const { store, t } = props;
      const view = store.useView();
      return h('div', { className: 'lsub-overlay' },
        h(Panel, {
          call: props.call, open: view.open, onClose: () => store.set({ open: false }), t,
          state: view.state, setState: (s) => store.set({ state: typeof s === 'function' ? s(view.state) : s }),
          segments: view.segments, setSegments: (s) => store.set({ segments: typeof s === 'function' ? s(view.segments) : s }),
          error: view.error, setError: (e) => store.set({ error: e }),
        }),
      );
    }

    // Inline dictionaries keep the Client self-contained (no Harness package imports).
    const DICT = {
      en: {
        'panel.title': 'Live subtitles',
        'panel.subtitle': 'System audio · local recognition',
        'panel.start': 'Start',
        'panel.stop': 'Stop',
        'panel.clear': 'Clear',
        'panel.minimize': 'Minimize',
        'panel.expand': 'Expand',
        'panel.running': 'Listening',
        'panel.starting': 'Starting…',
        'panel.stopped': 'Stopped',
        'panel.error': 'Error',
        'panel.empty': 'Start listening, then play audio from any app.',
        'panel.close': 'Close panel',
        'panel.permission': 'Grant Screen Recording / Audio Capture permission to DeepSeek Harness, then restart listening.',
        'panel.listeningHint': 'Listening to system audio',
        'panel.hotkey': 'Ctrl/Cmd+Shift+S',
      },
      zh: {
        'panel.title': '实时字幕',
        'panel.subtitle': '系统音频 · 本地识别',
        'panel.start': '开始监听',
        'panel.stop': '停止',
        'panel.clear': '清空',
        'panel.minimize': '最小化',
        'panel.expand': '展开',
        'panel.running': '监听中',
        'panel.starting': '启动中…',
        'panel.stopped': '已停止',
        'panel.error': '错误',
        'panel.empty': '点「开始监听」后播放任意应用的音频即可看到字幕。',
        'panel.close': '关闭面板',
        'panel.permission': '请在系统设置里给 DeepSeek Harness 授予「屏幕录制 / 音频采集」权限，然后重新点开始监听。',
        'panel.listeningHint': '正在监听系统音频',
        'panel.hotkey': 'Ctrl/Cmd+Shift+S',
      },
    };

    return {
      inject: ['slots', 'connection', 'locale'],
      apply(ctx) {
        const t = ctx.locale.bind('live-subtitles');

        const rpc = ctx.connection?.rpc;
        const call = async (endpoint, payload) => {
          if (rpc === undefined || typeof rpc.call !== 'function') throw new Error('RPC 通道不可用');
          const res = await rpc.call(RPC_CHANNEL, endpoint, payload ?? {});
          if (res?.ok !== true) throw new Error(res?.error?.message ?? '操作失败');
          if (res.value?.ok === false) throw new Error(res.value.message ?? '操作失败');
          return res.value;
        };

        const store = createViewState(call);

        ctx.effect(() => {
          const locale = ctx.locale.register('live-subtitles', DICT);
          const style = document.createElement('style');
          style.textContent = css;
          document.head.appendChild(style);

          const offBridge = ctx.slots.inject('shell.overlay', () => ctx.slots.register({
            name: 'shell.overlay',
            id: 'live-subtitles-bridge',
            inject: () => ({ store, call }),
          }, OverlayBridge));

          const offOverlay = ctx.slots.inject('shell.overlay', () => ctx.slots.register({
            name: 'shell.overlay',
            id: 'live-subtitles-overlay',
            locale: 'live-subtitles',
            inject: () => ({ store, call }),
          }, Overlay));

          const offSidebar = ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
            name: 'sidebar.footer.action',
            id: 'live-subtitles',
            order: 50,
            locale: 'live-subtitles',
            inject: () => ({ store }),
          }, SidebarEntry));

          return () => {
            offBridge?.();
            offOverlay?.();
            offSidebar?.();
            locale?.();
            style.remove();
          };
        }, 'dsh-live-subtitles: ui');
      },
    };
  },
});
