/**
 * 本地冒烟测试：用假的模块加载器 + 假 ctx / DOM 跑 client.js，
 * 验证 bundle 声明正确、apply 会注册四个插槽、卸载会移除注入的 style。
 * 不是浏览器验证，只覆盖插件自身的可加载性与注册分支。
 */
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

/** 极简 React 替身。 */
const React = {
  createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
  useRef: () => ({ current: null }),
  useEffect: () => {},
}

const registered = []
const slots = {
  inject(slotName, cb) {
    const r = cb()
    if (r && typeof r.next === 'function') for (const _ of r) {}
    return () => {}
  },
  register(options, component) { registered.push({ slot: options.name, id: options.id, component }); return () => {} },
}

let insertedStyle = null
let removed = false
globalThis.document = {
  createElement(tag) { return { tag, textContent: '', remove() { removed = true } } },
  head: { appendChild(node) { insertedStyle = node } },
  body: { appendChild() {} },
}
globalThis.window = { __ModuleLoader__: { load(def) { bundle = def } } }
globalThis.requestAnimationFrame = () => 0
globalThis.cancelAnimationFrame = () => {}

const effects = []
const ctx = {
  slots,
  get() { return { startSession() {} } },
  effect(fn) { const d = fn(); effects.push(d); return d },
}
// Session-scope standard props used by QuickPromptBridge / ComposerWhale.
const standardProps = {
  useInput: (sel) => sel({ draft: '', attachmentIds: [], draftRev: 0, phase: 'plain', occurrences: [], queue: [] }),
  inputActions: { setDraft() {}, submit() {} },
  useSession: (sel) => sel({ running: false, blank: true }),
  sessionId: 'test-session',
}
// Slots pass standard props to their components; mirror that for the smoke run.
const origRegister = slots.register.bind(slots)
slots.register = (options, component) => origRegister(options, (props) => component({ ...standardProps, ...(props || {}) }))

// 执行浏览器 bundle 注册（factory 里再实例化模块）
const loadCall = {}
globalThis.window.__ModuleLoader__.load = def => { loadCall.def = def }
new Function(source)()

const def = loadCall.def
if (def === undefined) throw new Error('client.js 没有调用 window.__ModuleLoader__.load')
if (def.id !== 'dsh-whale-ui') throw new Error(`module id 错误: ${def.id}`)
if (typeof def.factory !== 'function') throw new Error('bundle 没有 factory')

const mod = def.factory(name => {
  if (name === 'react') return React
  throw new Error(`unexpected require: ${name}`)
})
if (typeof mod.apply !== 'function') throw new Error('模块没有 apply')

mod.apply(ctx)

const expected = [
  'sidebar.brand.mark', 'sidebar.brand.name', 'conversation.hero.brand.mark',
  'conversation.input.right', 'conversation.input.dock',
  // 会话行悬浮条上的「移到顶部」鲸鱼娘按钮。
  'sidebar.workspaces.session.row.action',
]
for (const slot of expected) {
  if (!registered.some(r => r.slot === slot)) throw new Error(`没有注册插槽: ${slot}`)
}
const moveTop = registered.find(r => r.slot === 'sidebar.workspaces.session.row.action')
if (moveTop === undefined || moveTop.id !== 'dwhale-move-top') throw new Error('「移到顶部」按钮没有注册到会话行动作槽位')
if (insertedStyle === null) throw new Error('没有注入 style')

for (const d of effects) if (typeof d === 'function') await d()
if (!removed) throw new Error('卸载时没有移除 style')

// 会话列表「正在运行」的状态点：StateDot 在 state==='ongoing' 时渲染的就是
// <svg data-state="ongoing">（定义在 @deepseek-ai/dsh-client-ui-primitives，
// 内联进 web 前端 dist，不在各 ui-* 包的 bundle 里，所以按包名搜索找不到它）。
// 这组规则负责把那个 svg 换成鲸鱼图标，删掉它正在跑的会话就没有小标志了。
const css = insertedStyle.textContent
for (const rule of [
  'svg[data-state="ongoing"]',
  'svg[data-state="ongoing"] circle',
  'background-image:var(--dwhale-chat-icon)',
]) {
  if (!css.includes(rule)) throw new Error(`缺少运行中状态点的样式规则: ${rule}`)
}
if (!css.includes('@keyframes dwhale-spin-float')) throw new Error('缺少 dwhale-spin-float 动画')

// 「移到顶部」按钮与「隐藏原生置顶悬浮按钮」两条规则缺一不可：
// 置顶本身已经在「...」菜单里（内置 session.pin），悬浮条上只需要鲸鱼娘。
for (const rule of ['dwhale-top-btn', 'dwhale-top-icon']) {
  if (!css.includes(rule)) throw new Error(`缺少「移到顶部」按钮样式: ${rule}`)
}
for (const label of ['置顶会话', '取消置顶']) {
  if (!css.includes(`button[aria-label="${label}"]`)) throw new Error(`没有隐藏原生置顶悬浮按钮: ${label}`)
}

// 悬停提示必须走自绘 tooltip：Electron 里原生 title 出不来（或很晚才出），
// 所以按钮用 data-tip + ::after 画气泡，这两条缺了用户就看不到任何文字。
for (const rule of ['content:attr(data-tip)', '.dwhale-top-btn::after', '.dwhale-top-btn::before', '.dwhale-top-btn:hover::after']) {
  if (!css.includes(rule)) throw new Error(`缺少悬停提示样式: ${rule}`)
}
if (css.includes('title:')) throw new Error('按钮不应再依赖原生 title 属性')

console.log('whale-ui smoke ok: 6 slots registered, style cleaned up')
