/**
 * dsh-ask-inline · 浏览器半边
 *
 * 目标：agent 调用 ask_user_question 时，官方 UI 会用一个 composer takeover 把整个
 * 输入框占掉。本插件在 conversation.composer 链上以更低 priority 抢到首位，渲染
 * 「问题卡片 + 始终可用的自由输入框」。
 *
 * - 可以选择/跳过任意问题（部分回答）
 * - 也可以在底部输入框直接打字，作为补充/替代答案提交给 agent
 * - 提交走官方 PendingQuestion.answer()，因此答案语义与官方卡片一致
 *
 * 不 import 任何宿主包；PendingQuestion 没有从 client 入口导出，用 duck typing 识别。
 */
window.__ModuleLoader__.load({
  id: 'dsh-ask-inline',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useCallback } = React;

    const CSS = `
.dsh-ask-inline *{box-sizing:border-box}
.dsh-ask-inline{
  /* 跟随用户在「设置 → 外观 → 字号大小」里配置的会话字号 */
  --aif:var(--dsh-content-font-size,14px);
  --aif-sm:calc(var(--aif) - 2px);
  --aif-xs:calc(var(--aif) - 3px);
  --aif-indent:calc(var(--aif) + 12px);
  display:flex;flex-direction:column;gap:8px;
  padding:8px calc(var(--dsh-composer-side-clearance,0px) + 16px) 10px;
  color:var(--dsw-alias-label-primary,#e6e6e6);
  font:var(--aif)/1.55 var(--dsw-font-family,inherit);
  max-height:min(70vh,640px);
}
.dsh-ask-inline-card{
  display:flex;flex-direction:column;min-height:0;overflow:hidden;
  border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));
  border-radius:12px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.035));
}
.dsh-ask-inline-head{
  display:flex;align-items:center;justify-content:space-between;gap:8px;
  padding:8px 12px;border-bottom:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.08));
}
.dsh-ask-inline-title{font-size:var(--aif);font-weight:650;letter-spacing:.02em;color:var(--dsw-alias-label-secondary,#b6bac2)}
.dsh-ask-inline-wait{font-size:var(--aif-sm);color:var(--dsw-alias-label-tertiary,#8b8f98)}
.dsh-ask-inline-head-actions{display:flex;align-items:center;gap:6px}
.dsh-ask-inline-icon{
  display:inline-flex;align-items:center;justify-content:center;
  width:calc(var(--aif) + 10px);height:calc(var(--aif) + 10px);padding:0;border:0;border-radius:6px;background:transparent;
  color:var(--dsw-alias-label-tertiary,#8b8f98);font-size:var(--aif);cursor:pointer;
}
.dsh-ask-inline-icon:hover{background:var(--dsw-alias-bg-layer-3,rgba(255,255,255,.06));color:inherit}
.dsh-ask-inline-body{padding:10px 12px;overflow:auto;display:flex;flex-direction:column;gap:12px}
.dsh-ask-inline-q{display:flex;flex-direction:column;gap:6px}
.dsh-ask-inline-qhead{display:flex;align-items:baseline;gap:8px}
.dsh-ask-inline-qnum{
  flex:none;display:inline-flex;align-items:center;justify-content:center;
  min-width:calc(var(--aif) + 4px);height:calc(var(--aif) + 4px);padding:0 5px;border-radius:999px;
  background:var(--dsw-alias-bg-layer-3,rgba(255,255,255,.08));
  font-size:var(--aif-xs);color:var(--dsw-alias-label-tertiary,#8b8f98);
}
.dsh-ask-inline-qtext{font-size:var(--aif);font-weight:600;line-height:1.5;word-break:break-word}
.dsh-ask-inline-qdetail{
  margin:0 0 0 var(--aif-indent);font-size:var(--aif-sm);line-height:1.6;
  color:var(--dsw-alias-label-tertiary,#8b8f98);white-space:pre-wrap;word-break:break-word;
  max-height:96px;overflow:auto;
}
.dsh-ask-inline-opts{display:flex;flex-direction:column;gap:6px;margin-left:var(--aif-indent)}
.dsh-ask-inline-opt{
  display:flex;align-items:flex-start;gap:9px;width:100%;max-width:100%;
  min-height:0;padding:8px 10px;text-align:left;
  border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.14));
  border-radius:9px;background:var(--dsw-alias-bg-layer-3,rgba(255,255,255,.03));
  color:var(--dsw-alias-label-secondary,#b6bac2);font-size:var(--aif-sm);
  line-height:1.5;cursor:pointer;white-space:normal;
}
.dsh-ask-inline-opt:hover{border-color:var(--dsw-alias-border-l1,rgba(255,255,255,.24));background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.08))}
.dsh-ask-inline-opt[data-on="1"]{
  border-color:var(--dsw-alias-state-business-primary,#4b7cff);
  background:rgba(75,124,255,.12);color:var(--dsw-alias-label-primary,#e6e6e6);
}
.dsh-ask-inline-mark{
  position:relative;flex:none;width:calc(var(--aif) + 2px);height:calc(var(--aif) + 2px);margin-top:2px;
  border:1.5px solid var(--dsw-alias-label-tertiary,#8b8f98);border-radius:50%;background:transparent;
}
.dsh-ask-inline-opts[data-multi="1"] .dsh-ask-inline-mark{border-radius:4px}
.dsh-ask-inline-opt[data-on="1"] .dsh-ask-inline-mark{
  border-color:var(--dsw-alias-state-business-primary,#4b7cff);
  background:var(--dsw-alias-state-business-primary,#4b7cff);
}
.dsh-ask-inline-opt[data-on="1"] .dsh-ask-inline-mark::after{
  content:"";position:absolute;inset:0;margin:auto;width:32%;height:32%;border-radius:50%;background:#fff;
}
.dsh-ask-inline-opts[data-multi="1"] .dsh-ask-inline-opt[data-on="1"] .dsh-ask-inline-mark::after{
  content:"✓";display:flex;align-items:center;justify-content:center;inset:0;margin:0;
  width:100%;height:100%;border-radius:0;background:transparent;
  color:#fff;font-size:calc(var(--aif-xs) + 2px);font-weight:700;line-height:1;
}
.dsh-ask-inline-opt-text{display:flex;flex-direction:column;gap:2px;min-width:0}
.dsh-ask-inline-opt-label{font-weight:600;word-break:break-word}
.dsh-ask-inline-rec{
  display:inline-block;margin-left:6px;padding:0 5px;border-radius:999px;
  background:rgba(75,124,255,.18);color:var(--dsw-alias-state-business-primary,#6f9bff);
  font-size:var(--aif-xs);font-weight:600;vertical-align:1px;
}
.dsh-ask-inline-opt-desc{
  display:block;color:var(--dsw-alias-label-tertiary,#8b8f98);
  font-size:var(--aif-xs);font-weight:400;line-height:1.5;white-space:normal;word-break:break-word;
}
.dsh-ask-inline-skip{
  align-self:flex-start;margin:2px 0 0 var(--aif-indent);padding:2px 0;border:0;background:none;
  color:var(--dsw-alias-label-tertiary,#8b8f98);font-size:var(--aif-sm);cursor:pointer;
}
.dsh-ask-inline-skip:hover{color:var(--dsw-alias-state-error-primary,#ef7272)}
.dsh-ask-inline-skip[data-on="1"]{color:var(--dsw-alias-state-business-primary,#4b7cff)}
.dsh-ask-inline-custom{
  width:calc(100% - var(--aif-indent));margin-left:var(--aif-indent);min-height:calc(var(--aif) + 16px);max-height:96px;
  padding:6px 9px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));
  border-radius:8px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.02));
  color:inherit;font:var(--aif-sm)/1.5 var(--dsw-font-family,inherit);resize:vertical;outline:none;
}
.dsh-ask-inline-custom:focus{border-color:var(--dsw-alias-state-business-primary,#4b7cff)}
.dsh-ask-inline-custom::placeholder{color:var(--dsw-alias-label-tertiary,#8b8f98)}
.dsh-ask-inline-hint{
  margin-left:var(--aif-indent);font-size:var(--aif-sm);color:var(--dsw-alias-state-error-primary,#ef7272);
}
.dsh-ask-inline-composer{
  display:flex;flex-direction:column;gap:6px;
  padding:8px 10px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));
  border-radius:12px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.035));
}
.dsh-ask-inline-row{display:flex;align-items:flex-end;gap:8px}
.dsh-ask-inline-input{
  flex:1;min-width:0;min-height:calc(var(--aif) + 20px);max-height:168px;padding:7px 10px;
  border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.12));border-radius:9px;
  background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.02));color:inherit;
  font:var(--aif)/1.5 var(--dsw-font-family,inherit);resize:vertical;outline:none;
}
.dsh-ask-inline-input:focus{border-color:var(--dsw-alias-state-business-primary,#4b7cff)}
.dsh-ask-inline-input::placeholder{color:var(--dsw-alias-label-tertiary,#8b8f98)}
.dsh-ask-inline-send{
  flex:none;min-height:calc(var(--aif) + 20px);padding:0 14px;border:0;border-radius:9px;
  background:var(--dsw-alias-state-business-primary,#4b7cff);color:#fff;
  font-size:var(--aif-sm);font-weight:600;cursor:pointer;white-space:nowrap;
}
.dsh-ask-inline-send:disabled{opacity:.45;cursor:default}
.dsh-ask-inline-foot{
  display:flex;align-items:center;justify-content:space-between;gap:8px;
  font-size:var(--aif-xs);color:var(--dsw-alias-label-tertiary,#8b8f98);
}
.dsh-ask-inline-foot b{font-weight:600;color:var(--dsw-alias-label-secondary,#b6bac2)}
@media (max-width:420px){
  .dsh-ask-inline{padding-left:8px;padding-right:8px;--aif-indent:calc(var(--aif) + 2px)}
  .dsh-ask-inline-opts{gap:5px}
  .dsh-ask-inline-opt{padding:7px 8px;gap:7px}
}
`;

    // 从官方 option label 里剥掉推荐标记，并据此给默认选中。
    // 官方 parseRecommendedLabel 认三种写法：半角 (Recommended)、半角 (推荐)、全角 （推荐）；
    // 只认半角英文会让中文提问的推荐项既不被默认选中、又多显示一个「推荐」徽章。
    function parseRecommended(label) {
      const m = /\s*(?:\((?:recommended|推荐)\)|（(?:recommended|推荐)）)\s*$/i.exec(label);
      return m === null
        ? { label, recommended: false }
        : { label: label.slice(0, m.index), recommended: true };
    }

    // 计划审批（plan review）走官方专门的 PlanReviewPanel：它渲染 plan markdown、
    // 只允许 approve/decline 两个选项。这里的卡片是通用问题列表，接过去会把
    // plan 原文压成纯文本塞进小框，所以必须让位给官方 composer 链。
    function isPlanReview(candidate) {
      return candidate.kind === 'plan-review'
        || (Array.isArray(candidate.questions)
          && candidate.questions.some((q) => q?.intent?.kind === 'plan-review'));
    }

    function isQuestion(candidate) {
      return candidate !== null && typeof candidate === 'object'
        && Array.isArray(candidate.questions) && candidate.questions.length > 0
        && typeof candidate.answer === 'function'
        && typeof candidate.key === 'string'
        && typeof candidate.dismiss === 'function'
        && !isPlanReview(candidate);
    }

    function initialDrafts(questions) {
      return questions.map((q) => {
        const options = q.options || [];
        const recommended = options
          .filter(o => parseRecommended(o.label).recommended)
          .map(o => parseRecommended(o.label).label);
        return {
          selected: q.multiSelect === true ? recommended : recommended.slice(0, 1),
          custom: '',
          skipped: false,
        };
      });
    }

    function AskInline(props) {
      const pending = props.matched;
      const questions = pending.questions;
      const [drafts, setDrafts] = useState(() => initialDrafts(questions));
      const [text, setText] = useState('');
      const [busy, setBusy] = useState(false);
      const [error, setError] = useState('');
      const [collapsed, setCollapsed] = useState(false);
      const [snap, setSnap] = useState(() => (typeof pending.snapshot === 'function' ? pending.snapshot() : null));
      const composing = useRef(false);

      useEffect(() => {
        if (typeof pending.subscribe !== 'function') return;
        const refresh = () => {
          setSnap(typeof pending.snapshot === 'function' ? pending.snapshot() : null);
        };
        refresh();
        return pending.subscribe(refresh);
      }, [pending]);

      useEffect(() => {
        setDrafts(initialDrafts(questions));
        setText('');
        setError('');
      }, [pending.key]);

      const update = useCallback((i, patch) => {
        setDrafts(prev => prev.map((d, j) => j === i ? { ...d, ...patch } : d));
        setError('');
        // 用户动手了就冻结倒计时，与官方卡片行为一致
        if (typeof pending.engage === 'function') pending.engage();
      }, [pending]);

      const choose = (i, rawLabel) => {
        const { label } = parseRecommended(rawLabel);
        const d = drafts[i];
        if (questions[i].multiSelect === true) {
          const selected = d.selected.includes(label)
            ? d.selected.filter(x => x !== label)
            : [...d.selected, label];
          update(i, { selected, skipped: false });
        } else {
          update(i, { selected: [label], custom: '', skipped: false });
        }
      };

      const toggleSkip = i => {
        const d = drafts[i];
        update(i, { skipped: !d.skipped, ...(d.skipped ? {} : { selected: [], custom: '' }) });
      };

      const submit = async () => {
        if (busy) return;
        const answerable = snap === null || snap.channel !== 'none';
        if (!answerable) {
          setError('问题还没准备好，请稍等一下');
          return;
        }
        const trimmed = text.trim();
        const next = drafts.map(d => ({ ...d }));
        if (trimmed !== '') {
          // 把自由文本塞进第一个还没回答的问题；全部回答了就放到最后一个。
          let target = next.findIndex(d => !d.skipped && d.selected.length === 0 && d.custom.trim() === '');
          if (target < 0) target = next.length - 1;
          const d = next[target];
          const single = questions[target].multiSelect !== true;
          next[target] = {
            ...d,
            skipped: false,
            custom: d.custom.trim() === '' ? trimmed : `${d.custom.trim()}\n${trimmed}`,
            selected: single && d.custom.trim() === '' ? [] : d.selected,
          };
        }
        // 没作答的题自动跳过，实现「只回答部分问题」。
        for (let i = 0; i < next.length; i++) {
          const d = next[i];
          if (!d.skipped && d.selected.length === 0 && d.custom.trim() === '') {
            next[i] = { ...d, skipped: true };
          }
        }
        const answer = {
          answers: questions.map((q, i) => {
            const d = next[i];
            if (d.skipped) return { id: q.id, selected: [] };
            const custom = d.custom.trim();
            return {
              id: q.id,
              selected: custom === '' || q.multiSelect === true ? d.selected : [],
              ...(custom === '' ? {} : { custom }),
            };
          }),
        };
        setBusy(true);
        setError('');
        try {
          await pending.answer(answer);
          setText('');
          setDrafts(next);
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e));
        } finally {
          setBusy(false);
        }
      };

      const onTextKeyDown = e => {
        if (e.key === 'Enter' && !e.shiftKey && !composing.current && !e.nativeEvent.isComposing) {
          e.preventDefault();
          void submit();
        }
      };

      // 焦点在卡片内时 Esc 关闭卡片，与底部提示一致；不拦截宿主其它 Esc 行为。
      const onRootKeyDown = e => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          void pending.dismiss();
        }
      };

      const countdown = snap && snap.countdown;
      const waitLabel = countdown
        ? (countdown.running ? `${Math.ceil(countdown.remainingMs / 1000)}s` : '已暂停')
        : (snap && snap.state === 'continued' ? '可稍后回答' : '');

      return h('div', { className: 'dsh-ask-inline', 'data-ask-inline': '', onKeyDown: onRootKeyDown },
        h('style', null, CSS),
        h('div', { className: 'dsh-ask-inline-card' },
          h('div', { className: 'dsh-ask-inline-head' },
            h('span', { className: 'dsh-ask-inline-title' },
              questions.length > 1 ? `智能体提问 · ${questions.length} 题` : '智能体提问'),
            h('div', { className: 'dsh-ask-inline-head-actions' },
              waitLabel ? h('span', { className: 'dsh-ask-inline-wait' }, waitLabel) : null,
              countdown && countdown.running && typeof pending.takeTime === 'function'
                ? h('button', {
                    type: 'button', className: 'dsh-ask-inline-icon', title: '慢慢回答（暂停倒计时）',
                    onClick: () => pending.takeTime(),
                  }, '⏸')
                : null,
              h('button', {
                type: 'button', className: 'dsh-ask-inline-icon', title: collapsed ? '展开问题' : '收起问题',
                'aria-expanded': !collapsed,
                onClick: () => setCollapsed(v => !v),
              }, collapsed ? '▴' : '▾'),
              h('button', {
                type: 'button', className: 'dsh-ask-inline-icon', title: '隐藏卡片（可从工具调用行重新打开）',
                onClick: () => { void pending.dismiss(); },
              }, '×'),
            ),
          ),
          !collapsed ? h('div', { className: 'dsh-ask-inline-body' },
            questions.map((q, i) => {
              const d = drafts[i];
              const options = q.options || [];
              return h('div', { className: 'dsh-ask-inline-q', key: q.id || String(i) },
                h('div', { className: 'dsh-ask-inline-qhead' },
                  h('span', { className: 'dsh-ask-inline-qnum' }, String(i + 1)),
                  h('span', { className: 'dsh-ask-inline-qtext' }, q.question),
                ),
                q.detail ? h('div', { className: 'dsh-ask-inline-qdetail' }, q.detail) : null,
                options.length > 0 ? h('div', { className: 'dsh-ask-inline-opts', 'data-multi': q.multiSelect === true ? '1' : '0', role: 'group' },
                  options.map((o, oi) => {
                    const parsed = parseRecommended(o.label);
                    const on = d.selected.includes(parsed.label);
                    return h('button', {
                      type: 'button', key: `${oi}-${parsed.label}`,
                      className: 'dsh-ask-inline-opt', 'data-on': on ? '1' : '0',
                      'aria-pressed': on,
                      onClick: () => choose(i, o.label),
                    },
                      h('span', { className: 'dsh-ask-inline-mark', 'aria-hidden': 'true' }),
                      h('span', { className: 'dsh-ask-inline-opt-text' },
                        h('span', { className: 'dsh-ask-inline-opt-label' }, parsed.label,
                          parsed.recommended ? h('span', { className: 'dsh-ask-inline-rec' }, '推荐') : null),
                        o.description ? h('span', { className: 'dsh-ask-inline-opt-desc' }, o.description) : null,
                      ),
                    );
                  }),
                ) : null,
                options.length > 0 ? h('button', {
                  type: 'button', className: 'dsh-ask-inline-skip', 'data-on': d.skipped ? '1' : '0',
                  onClick: () => toggleSkip(i),
                }, d.skipped ? '已跳过（点击撤销）' : '跳过这题') : null,
                h('textarea', {
                  className: 'dsh-ask-inline-custom', rows: 1,
                  placeholder: options.length > 0 ? '用自己的话回答这题（可选）' : '输入你的答案',
                  value: d.custom,
                  onChange: e => update(i, { custom: e.target.value, skipped: false }),
                  onKeyDown: e => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void submit();
                    }
                  },
                  onCompositionStart: () => { composing.current = true; },
                  onCompositionEnd: () => { composing.current = false; },
                }),
              );
            }),
            error ? h('div', { className: 'dsh-ask-inline-hint' }, error) : null,
          ) : null,
        ),
        h('div', { className: 'dsh-ask-inline-composer' },
          h('div', { className: 'dsh-ask-inline-row' },
            h('textarea', {
              className: 'dsh-ask-inline-input', rows: 1,
              placeholder: '直接输入文字回答（Enter 发送，Shift+Enter 换行）',
              value: text,
              disabled: busy,
              onChange: e => setText(e.target.value),
              onKeyDown: onTextKeyDown,
              onCompositionStart: () => { composing.current = true; },
              onCompositionEnd: () => { composing.current = false; },
              autoFocus: true,
            }),
            h('button', {
              type: 'button', className: 'dsh-ask-inline-send', disabled: busy,
              onClick: () => { void submit(); },
            }, busy ? '提交中…' : '回答'),
          ),
          h('div', { className: 'dsh-ask-inline-foot' },
            h('span', null,
              '可只选部分选项，其余会自动跳过；也可什么都不选，直接输入文字。'),
            h('span', null, h('b', null, 'Esc'), ' 关闭卡片'),
          ),
        ),
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.composer', () => ctx.slots.register(
          {
            name: 'conversation.composer',
            priority: -10,
            select: ({ pendingInteraction }) => isQuestion(pendingInteraction) ? pendingInteraction : null,
          },
          AskInline,
        ));
      },
    };
  },
});
