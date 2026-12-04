/**
 * aggregate.js 的纯逻辑测试。
 *
 * 用法：node tests/aggregate.mjs
 * 覆盖：三家真实响应形态、缺字段/未登录/报错、余额取值优先级、
 *       签到状态来源、账号补充余额、格式化。
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = dirname(fileURLToPath(import.meta.url));
const {
  PROVIDERS, asNumber, normalizeProvider, formatCredits,
} = await import(join(DIR, '..', 'aggregate.js'));

let pass = 0;
let fail = 0;
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) pass += 1; else fail += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) console.log(`       期望: ${JSON.stringify(expected)}\n       实际: ${JSON.stringify(actual)}`);
}
const providerOf = (id) => PROVIDERS.find((p) => p.id === id);
const cn = (id) => providerOf(id).regions[0];

// ---- asNumber ----
check('asNumber: 数字', asNumber(12.5), 12.5);
check('asNumber: 数字字符串', asNumber('1390'), 1390);
check('asNumber: 空字符串', asNumber(''), null);
check('asNumber: 非数字字符串', asNumber('abc'), null);
check('asNumber: null', asNumber(null), null);
check('asNumber: NaN', asNumber(NaN), null);

// ---- normalizeProvider: 三家真实形态 ----
const trae = {
  status: 'signed-in', accountName: 'sz',
  credits: { total: 3500, consumed: 2106.32, available: 1393.68, generalAvailable: 1393.6768 },
  accounts: [{ accountName: 'sz', selected: true }, { accountName: 'sz2', selected: false }],
  pool: { accounts: [
    { accountName: 'sz', checkedInToday: true, credits: 1393.6768 },
    { accountName: 'sz2', checkedInToday: false },
  ] },
};
const traeCard = normalizeProvider(providerOf('trae'), cn('trae'), trae, null);
check('Trae 余额取 generalAvailable', traeCard.balance, 1393.6768);
check('Trae 签到来自 pool', traeCard.checkedIn, true);
check('Trae 账号名', traeCard.account, 'sz');
check('Trae 账号池签到', traeCard.accounts.map((a) => a.checkedIn), [true, false]);

const workbuddy = {
  status: 'signed-in', accountName: '0.5',
  credits: { total: 2336.13, packages: [] },
  checkin: { todayCheckedIn: true, streakDays: 10, todayCredit: 100 },
  accounts: [{ accountName: '0.5', selected: true }, { accountName: '鉴往知来', selected: false }],
  pool: { accounts: [
    { accountName: '0.5', checkedInToday: true, credits: 2336.13 },
    { accountName: '鉴往知来', checkedInToday: true, credits: 2271.65 },
  ] },
};
const wbCard = normalizeProvider(providerOf('workbuddy'), cn('workbuddy'), workbuddy, null);
check('WorkBuddy 余额取 credits.total', wbCard.balance, 2336.13);
check('WorkBuddy 签到来自 checkin.todayCheckedIn', wbCard.checkedIn, true);
check('WorkBuddy 连续签到天数', wbCard.streak, 10);

const qoder = {
  status: 'signed-in', accountName: 'szbaba199305@163.com',
  credits: { total: 1390, packages: [{ packageName: 'addon', remain: 1390, size: 1400 }] },
  accounts: [{ accountName: 'szbaba199305@163.com', selected: false }],
  pool: { accounts: [{ accountName: 'szbaba199305@163.com', checkedInToday: false, credits: 1390 }] },
};
const qoderCard = normalizeProvider(providerOf('qoder'), cn('qoder'), qoder, null);
check('Qoder 余额取 credits.total', qoderCard.balance, 1390);
check('Qoder 签到来自 pool', qoderCard.checkedIn, false);
check('Qoder 无连续签到字段', qoderCard.streak, null);

// ---- 海外版（同插件 ?region=global）----
const globalRegion = (id) => providerOf(id).regions.find((r) => r.key === 'global');
const wbGlobal = normalizeProvider(providerOf('workbuddy'), globalRegion('workbuddy'), {
  status: 'signed-in', accountName: 'szprob',
  credits: { total: 425.32 },
  accounts: [{ accountName: 'szprob', selected: true }, { accountName: 'songze0522@gmail.com', selected: false }],
  pool: { accounts: [
    { accountName: 'szprob', credits: 425.32, checkedInToday: null },
    { accountName: 'songze0522@gmail.com', credits: 199.08, checkedInToday: null },
  ] },
  checkin: { active: false, todayCheckedIn: false },
}, null);
check('WorkBuddy 海外版卡片 id', wbGlobal.id, 'workbuddy-global');
check('WorkBuddy 海外版标签', wbGlobal.label, 'WorkBuddy · 海外版');
check('WorkBuddy 海外版余额', wbGlobal.balance, 425.32);
check('WorkBuddy 海外版账号数', wbGlobal.accounts.length, 2);
check('WorkBuddy 海外版 region', wbGlobal.region, 'global');

const qoderGlobal = normalizeProvider(providerOf('qoder'), globalRegion('qoder'), {
  status: 'signed-in', accountName: 'ze song',
  credits: { total: 1500 },
  accounts: [{ accountName: 'ze song', selected: false }],
  pool: { accounts: [{ accountName: 'ze song', credits: 1500, checkedInToday: false }] },
}, null);
check('Qoder 海外版卡片 id', qoderGlobal.id, 'qoder-global');
check('Qoder 海外版余额', qoderGlobal.balance, 1500);
check('Qoder 海外版账号', qoderGlobal.accounts[0].name, 'ze song');

// ---- 账号补充 credits ----
// pool 里有余额时以 pool 为准（最新），account-credits 只作补充。
const wbWithExtra = normalizeProvider(providerOf('workbuddy'), cn('workbuddy'), workbuddy, [
  { id: 'x', accountName: '鉴往知来', credits: 999 },
]);
check('pool 有余额时不被 account-credits 覆盖', wbWithExtra.accounts[1].balance, 2271.65);
const noPool = { ...workbuddy, pool: { accounts: [] } };
const wbById = normalizeProvider(providerOf('workbuddy'), cn('workbuddy'), {
  ...noPool,
  accounts: [{ id: 'a1', accountName: '0.5', selected: true }],
}, [{ id: 'a1', accountName: '0.5', credits: 777 }]);
check('无 pool 余额时按 id 从 account-credits 补充', wbById.accounts[0].balance, 777);
const wbByName = normalizeProvider(providerOf('workbuddy'), cn('workbuddy'), noPool, [
  { accountName: '鉴往知来', credits: 888 },
]);
check('无 pool 余额时按账号名从 account-credits 补充', wbByName.accounts[1].balance, 888);

// ---- 异常态 ----
check('无数据', normalizeProvider(providerOf('trae'), cn('trae'), null, null).error, '无数据');
check('未登录', normalizeProvider(providerOf('trae'), cn('trae'), { status: 'not-signed-in' }, null).error, '未登录');
check('error 字段', normalizeProvider(providerOf('trae'), cn('trae'), { error: 'HTTP 500' }, null).error, 'HTTP 500');
check('signedIn=false 时其他字段为空', normalizeProvider(providerOf('qoder'), cn('qoder'), { status: 'no' }, null).balance, null);
check('缺 credits 时余额为 null', normalizeProvider(providerOf('trae'), cn('trae'), { status: 'signed-in', credits: {}, accounts: [] }, null).balance, null);
check('缺 pool 时签到为 null', normalizeProvider(providerOf('trae'), cn('trae'), { status: 'signed-in', credits: {}, accounts: [] }, null).checkedIn, null);

// ---- formatCredits ----
check('formatCredits 整数', formatCredits(1390), '1390');
check('formatCredits 小数', formatCredits(1393.68), '1393.7');
check('formatCredits 大数', formatCredits(12345), '12.3k');
check('formatCredits 空', formatCredits(null), '—');

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
