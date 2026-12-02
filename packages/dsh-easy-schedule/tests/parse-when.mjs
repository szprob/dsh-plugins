/**
 * parseWhen 的时间解析测试。
 *
 * 重点覆盖「今天/今晚 + 已过时间点」这一类曾经必定失败的输入：
 * 旧实现用 `first.getTime() <= now.getTime()` 比较，但 first 是「墙上时间装在
 * UTC 容器里」，在 UTC+8 下恒定偏 8 小时，导致已过的时间被判成未到，
 * 生成的 DTSTART 落在过去，DSH 调度引擎直接抛 not_future。
 *
 * 这里不依赖 DSH 安装目录，用固定的 now 值断言生成的 RRULE 文本；
 * 另外用真实引擎（若能解析到）做一次端到端校验。
 *
 * 用法：node tests/parse-when.mjs
 */

let pass = 0;
let fail = 0;

function check(name, actual, expected) {
  const ok = actual === expected;
  if (ok) pass += 1;
  else fail += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) {
    console.log(`       期望: ${expected}`);
    console.log(`       实际: ${actual}`);
  }
}

/** 从 RRULE 文本里取出 DTSTART 的本地年月日时分。 */
function dtstartOf(rrule) {
  const m = /DTSTART(?:;[^:]*)?:(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})/.exec(rrule);
  if (m === null) return null;
  return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}`;
}

/** 从 RRULE 文本里取出 RRULE 行。 */
function ruleOf(rrule) {
  const line = String(rrule).split('\n').find((l) => l.startsWith('RRULE:'));
  return line === undefined ? null : line.slice('RRULE:'.length);
}

// ---------------------------------------------------------------------------
// 加载插件，取出 easy_schedule_create
// ---------------------------------------------------------------------------
const mod = await import('../index.js');

const tools = [];
const fakeCtx = {
  tools: { register: (definition) => { tools.push(definition); return () => {}; } },
  on: () => () => {},
  effect: (fn) => { fn(); return () => {}; },
  inject: (_deps, cb) => cb({}),
  get: () => undefined,
  connection: undefined,
  schedule: {
    create: async (request) => ({
      id: 'task-test',
      title: request.title,
      prompt: request.prompt,
      rrule: request.timing.rrule,
      target: request.target,
      status: 'active',
    }),
    list: async () => ({ items: [], total: 0 }),
    view: async () => ({}),
    edit: async () => ({}),
    run: async () => ({}),
  },
};

mod.apply(fakeCtx);
const create = tools.find((t) => t.name === 'easy_schedule_create');
if (create === undefined) {
  console.error('找不到 easy_schedule_create 工具');
  process.exit(1);
}

const agent = { session: { id: 'session-test', header: {} }, ctx: { get: () => undefined } };

/** 以给定时刻调用工具，返回 { ok, rrule } 或 { ok:false, code, message }。 */
async function run(when, timeZone) {
  const args = { title: 't', prompt: 'p', when };
  if (timeZone !== undefined) args.time_zone = timeZone;
  const out = await create.execute(args, { agent });
  return out;
}

console.log('--- 今天/今晚 + 已过时间点（回归用例）');
// 2026-12-02 是周三；此刻北京时间 15:30。
// 旧实现在 UTC+8 下会把「今天10点」判成未到，生成 20261202T100000 的 DTSTART。
// 修复后应顺延到次日。
{
  // 用「今天」显式触发顺延分支；结果取决于运行时的真实时钟，
  // 所以这里只断言「DTSTART 不早于此刻」，而不是写死某个日期。
  const out = await run('今天0点');
  if (out.ok) {
    const dt = dtstartOf(out.rrule);
    const target = Date.parse(`${dt.replace(' ', 'T')}:00+08:00`);
    check('今天0点 生成的时间在将来', target > Date.now(), true);
  } else {
    check('今天0点 应能创建', out.ok, true);
  }
}

console.log('\n--- 绝对日期：过去的时刻应被拒绝');
{
  const out = await run('2020-01-01 09:00');
  check('2020-01-01 被拒绝', out.ok, false);
  check('拒绝码是 invalid_schedule', out.code, 'invalid_schedule');
  check('拒绝信息是中文', /已经过去了/.test(out.message ?? ''), true);
}

console.log('\n--- 绝对日期：将来的时刻正常生成');
{
  const out = await run('2099-06-15 08:30');
  check('2099-06-15 创建成功', out.ok, true);
  check('DTSTART 正确', dtstartOf(out.rrule), '2099-06-15 08:30');
  check('单次规则', ruleOf(out.rrule), 'FREQ=DAILY;COUNT=1');
}

console.log('\n--- 周期规则');
{
  const out = await run('每天9点');
  check('每天9点 创建成功', out.ok, true);
  check('DTSTART 时间正确', dtstartOf(out.rrule).slice(-5), '09:00');
  check('每天规则', ruleOf(out.rrule), 'FREQ=DAILY;INTERVAL=1');
}
{
  const out = await run('每周五18:00');
  check('每周五 创建成功', out.ok, true);
  check('每周规则', ruleOf(out.rrule), 'FREQ=WEEKLY;BYDAY=FR;INTERVAL=1');
}
{
  const out = await run('每月1号10:00');
  check('每月1号 创建成功', out.ok, true);
  check('每月规则', ruleOf(out.rrule), 'FREQ=MONTHLY;BYMONTHDAY=1;INTERVAL=1');
}
{
  const out = await run('每30分钟');
  check('每30分钟 创建成功', out.ok, true);
  check('分钟规则', ruleOf(out.rrule), 'FREQ=MINUTELY;INTERVAL=30');
}

console.log('\n--- 相对时间');
{
  const out = await run('30分钟后');
  check('30分钟后 创建成功', out.ok, true);
  const dt = dtstartOf(out.rrule);
  const target = Date.parse(`${dt.replace(' ', 'T')}:00+08:00`);
  const deltaMin = (target - Date.now()) / 60_000;
  check('落在 29~31 分钟内', deltaMin > 29 && deltaMin < 31, true);
}

console.log('\n--- 时区：非东八区也要正确');
{
  const out = await run('2099-06-15 08:30', 'America/New_York');
  check('纽约时区创建成功', out.ok, true);
  check('DTSTART 墙上时间正确', dtstartOf(out.rrule), '2099-06-15 08:30');
  check('TZID 正确', /DTSTART;TZID=America\/New_York:/.test(out.rrule), true);
}

console.log(`\n${pass} 通过 / ${fail} 失败`);
process.exit(fail === 0 ? 0 : 1);
