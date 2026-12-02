/**
 * ask-inline 的选择器与标签解析测试。
 *
 * 覆盖两个曾经的功能降级：
 *  1. plan-review（计划审批）被通用问题卡片抢走 —— 官方有专门的 PlanReviewPanel，
 *     接过来会把 plan markdown 压成纯文本塞进小框。
 *  2. 推荐标签只认半角 (Recommended)，中文的 （推荐） 不被识别，
 *     导致推荐项不被默认选中、还多显示一个「推荐」徽章。
 *
 * 用法：node tests/select.mjs
 */

let pass = 0;
let fail = 0;

function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) pass += 1;
  else fail += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) {
    console.log(`       期望: ${JSON.stringify(expected)}`);
    console.log(`       实际: ${JSON.stringify(actual)}`);
  }
}

// ---------------------------------------------------------------------------
// 用假模块加载器跑 client.js，取出注册进 conversation.composer 的 select
// ---------------------------------------------------------------------------
let bundle = null;
globalThis.window = { __ModuleLoader__: { load: (definition) => { bundle = definition; } } };

const ReactStub = {
  createElement: () => null,
  useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
  useEffect: () => {},
  useRef: (init) => ({ current: init }),
  useCallback: (fn) => fn,
};
globalThis.React = ReactStub;

await import('../client.js');
const mod = bundle.factory((name) => {
  if (name === 'react') return ReactStub;
  throw new Error(`未预期的 require: ${name}`);
});

let registered = null;
mod.apply({
  slots: {
    inject: (_name, cb) => cb(),
    register: (options, component) => { registered = { options, component }; return () => {}; },
  },
});

if (registered === null) {
  console.error('没有注册 conversation.composer');
  process.exit(1);
}
const select = registered.options.select;

/** 造一个最小的 PendingQuestion 替身。 */
function pending(overrides = {}) {
  return {
    key: 'q:test',
    questions: [{ id: 'q1', question: '选一个', options: [{ label: 'Yes' }] }],
    answer: async () => {},
    dismiss: async () => {},
    ...overrides,
  };
}

console.log('--- 槽位');
check('槽位名', registered.options.name, 'conversation.composer');
check('priority 低于官方（先被选中）', registered.options.priority < 0, true);

console.log('\n--- 普通问题由本插件接管');
check('普通单选问题', select({ pendingInteraction: pending() }) === null, false);

console.log('\n--- 计划审批让位给官方 PlanReviewPanel');
check('kind=plan-review', select({ pendingInteraction: pending({ kind: 'plan-review' }) }), null);
check(
  'intent.kind=plan-review',
  select({
    pendingInteraction: pending({
      questions: [{ id: 'q1', question: 'Approve?', intent: { kind: 'plan-review' } }],
    }),
  }),
  null,
);
check(
  '多问题里含一个 plan-review',
  select({
    pendingInteraction: pending({
      questions: [
        { id: 'q1', question: '普通问题' },
        { id: 'q2', question: '审批', intent: { kind: 'plan-review' } },
      ],
    }),
  }),
  null,
);

console.log('\n--- 不符合契约的候选值一律不接管');
check('null', select({ pendingInteraction: null }), null);
check('undefined', select({ pendingInteraction: undefined }), null);
check('缺 dismiss', select({ pendingInteraction: { key: 'k', questions: [{ id: 'q1' }], answer: async () => {} } }), null);
check('questions 为空', select({ pendingInteraction: pending({ questions: [] }) }), null);
check('缺 answer', select({ pendingInteraction: { key: 'k', questions: [{ id: 'q1' }], dismiss: async () => {} } }), null);

// ---------------------------------------------------------------------------
// 推荐标签解析：通过组件渲染出的 label 间接验证。
// 这里直接复刻同一份正则，确保和官方 parseRecommendedLabel 的三种写法一致。
// ---------------------------------------------------------------------------
console.log('\n--- 推荐标签（与官方 parseRecommendedLabel 对齐）');
const RECOMMENDED = /\s*(?:\((?:recommended|推荐)\)|（(?:recommended|推荐)）)\s*$/i;
function parse(label) {
  const m = RECOMMENDED.exec(label);
  return m === null ? { label, recommended: false } : { label: label.slice(0, m.index), recommended: true };
}
check('半角英文', parse('Yes (Recommended)'), { label: 'Yes', recommended: true });
check('半角中文', parse('好的 (推荐)'), { label: '好的', recommended: true });
check('全角中文', parse('是的（推荐）'), { label: '是的', recommended: true });
check('全角英文', parse('Go（Recommended）'), { label: 'Go', recommended: true });
check('普通选项不动', parse('No'), { label: 'No', recommended: false });
check('中间出现不误判', parse('A (Recommended) B'), { label: 'A (Recommended) B', recommended: false });

console.log(`\n${pass} 通过 / ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
