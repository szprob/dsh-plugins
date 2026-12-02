/**
 * dsh-easy-schedule
 *
 * WorkBuddy / Qoder 风格的定时任务：用大白话说明"什么时候做什么"，
 * 由 DSH 内置的 schedule 服务负责持久化、到点投递和重启补偿。
 *
 * 带客户端面板（侧栏「定时任务」）和 agent 工具；两者操作同一份内置 schedule 任务。
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';

const DEFAULT_TIME_ZONE = 'Asia/Shanghai';

// ---- 定时任务指定模型的持久化映射 ----
// { tasks: { <taskId>: <modelKey> }, sessions: { <sessionId>: {provider, model} } }
// tasks 用于 UI 回显；sessions 供 schedule/resolve-agent waterfall 读取。
const MODEL_STORE_PATH = join(
  process.env.DSH_PROFILE_DIR || join(homedir(), '.dsh', 'profiles', process.env.DSH_PROFILE || 'desktop'),
  'easy-schedule-models.json',
);

function loadModelStore() {
  try {
    const data = JSON.parse(readFileSync(MODEL_STORE_PATH, 'utf8'));
    return { tasks: data.tasks ?? {}, sessions: data.sessions ?? data };
  } catch {
    return { tasks: {}, sessions: {} };
  }
}

function saveModelStore(store) {
  try {
    mkdirSync(dirname(MODEL_STORE_PATH), { recursive: true });
    writeFileSync(MODEL_STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch {
    // 持久化失败不影响主体功能
  }
}

function parseModelKey(key) {
  if (typeof key !== 'string' || key === '' || key === 'default') return undefined;
  const sep = key.indexOf('::');
  if (sep < 0) return undefined;
  const provider = key.slice(0, sep);
  const model = key.slice(sep + 2);
  return provider && model ? { provider, model } : undefined;
}

const WEEKDAY_CN = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };
const WEEKDAY_EN = {
  sunday: 7, monday: 1, tuesday: 2, wednesday: 3,
  thursday: 4, friday: 5, saturday: 6,
};
const WEEKDAY_CODE = { 1: 'MO', 2: 'TU', 3: 'WE', 4: 'TH', 5: 'FR', 6: 'SA', 7: 'SU' };

/** 把某个时刻的"墙上时间"拆出来（用于生成 DTSTART 的本地时间部分）。 */
function zonedParts(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = Object.fromEntries(formatter.formatToParts(date).map((p) => [p.type, p.value]));
  let hour = String(parts.hour ?? '00').padStart(2, '0');
  if (hour === '24') hour = '00';
  return {
    year: Number(parts.year), month: Number(parts.month), day: Number(parts.day),
    hour: Number(hour), minute: Number(parts.minute), second: Number(parts.second),
  };
}

/** 用 UTC 容器承载"墙上时间"，只在 DTSTART 里输出其年月日时分秒，TZID 负责换算。 */
function wallDate(year, month, day, hour, minute, second = 0) {
  return new Date(Date.UTC(year, month - 1, day, hour, minute, second));
}

function pad(value, width = 2) {
  return String(value).padStart(width, '0');
}

function isoWeekday(date) {
  return ((date.getUTCDay() + 6) % 7) + 1; // 1=Mon .. 7=Sun
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** 解析用户口中的时间点，返回 { hour, minute } 或 null。 */
function extractTime(text) {
  let match = text.match(/(?:^|[^\d])(\d{1,2})\s*[:：]\s*(\d{1,2})(?!\d)/);
  if (match) return { hour: Number(match[1]), minute: Number(match[2]) };

  match = text.match(/(\d{1,2})\s*(?:点|时)\s*(?:(\d{1,2})\s*分?)?/);
  if (match) {
    const hour = Number(match[1]);
    const minute = match[2] === undefined ? 0 : Number(match[2]);
    return { hour, minute };
  }

  match = text.match(/\b(\d{1,2})\s*(am|pm)\b/i);
  if (match) {
    let hour = Number(match[1]);
    const meridiem = match[2].toLowerCase();
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
    return { hour, minute: 0 };
  }
  return null;
}

function applyMeridiem(text, time) {
  if (/(下午|傍晚|晚上|夜里|今晚|晚)/.test(text) && time.hour < 12) time.hour += 12;
  if (/(上午|早上|早晨|凌晨)/.test(text) && time.hour === 12) time.hour = 0;
  if (time.hour > 23) time.hour -= 24;
  return time;
}

function collectWeekdays(text, lower) {
  const days = new Set();

  if (/(工作日|工作日每天|weekday|weekdays)/.test(text) || /(工作日|weekday)/.test(lower)) {
    [1, 2, 3, 4, 5].forEach((day) => days.add(day));
  }
  const cnRun = text.match(/周([一二三四五六日天]{1,7})|星期([一二三四五六日天]{1,7})/);
  if (cnRun) {
    for (const ch of (cnRun[1] || cnRun[2])) {
      if (WEEKDAY_CN[ch]) days.add(WEEKDAY_CN[ch]);
    }
  }
  const enRun = lower.match(/every\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)/);
  if (enRun && WEEKDAY_EN[enRun[1]]) days.add(WEEKDAY_EN[enRun[1]]);
  const enList = lower.match(/\b(mon|tue|wed|thu|fri|sat|sun)\b/g);
  if (enList) {
    const shortToLong = { mon: 'monday', tue: 'tuesday', wed: 'wednesday', thu: 'thursday', fri: 'friday', sat: 'saturday', sun: 'sunday' };
    for (const token of enList) days.add(WEEKDAY_EN[shortToLong[token]]);
  }
  return [...days].sort((a, b) => a - b);
}

/**
 * 把自然语言时间描述解析成 DSH schedule 需要的 RRULE 字符串。
 * 返回 { rrule, description, scheduledWall }。
 */
function parseWhen(when, timeZone, now = new Date()) {
  const text = String(when ?? '').trim();
  if (text === '') throw new Error('when 不能为空。请说明执行时间，例如"每天早上9点"或"每周五18:00"。');

  const lower = text.toLowerCase();
  if (!/^[\x20-\x7e]*$/.test(text) && !/^[A-Za-z0-9\s:,;\-/:]+$/.test(text)) {
    // 中文文本，无需额外处理；保留原串用于匹配
  }

  const nowWall = zonedParts(now, timeZone);
  const today = wallDate(nowWall.year, nowWall.month, nowWall.day, 0, 0);
  // 所有 `first` 都是「墙上时间装在 UTC 容器里」（wallDate），所以和它比较的下界
  // 也必须是同一个坐标系里的当前墙上时间，不能用 now.getTime()——那差一个时区偏移
  // （UTC+8 下恒偏 8 小时），会让「今天已过的时间点」被判成还没到。
  const nowWallMs = wallDate(
    nowWall.year, nowWall.month, nowWall.day,
    nowWall.hour, nowWall.minute, nowWall.second,
  ).getTime();
  /** 判断一个墙上时间是否已过去（含 1 秒容差）。 */
  const isPast = (wall) => wall.getTime() <= nowWallMs + 1000;
  const rawTime = extractTime(text);
  const time = rawTime === null ? null : applyMeridiem(text, rawTime);

  const build = (rule, first, note) => {
    const stamp = `DTSTART;TZID=${timeZone}:${first.getUTCFullYear()}${pad(first.getUTCMonth() + 1)}${pad(first.getUTCDate())}T${pad(first.getUTCHours())}${pad(first.getUTCMinutes())}${pad(first.getUTCSeconds())}`;
    return {
      rrule: `${stamp}\nRRULE:${rule}`,
      description: note,
      scheduledWall: `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-${pad(first.getUTCDate())} ${pad(first.getUTCHours())}:${pad(first.getUTCMinutes())} (${timeZone})`,
    };
  };

  const h = time === null ? nowWall.hour : time.hour;
  const mi = time === null ? nowWall.minute : time.minute;
  const at = (base, hour = h, minute = mi) => wallDate(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), hour, minute);
  const nextDay = (base, days) => wallDate(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate() + days, h, mi);

  // 1) "N 分钟后 / N 小时后" -> 单次
  let match = text.match(/(\d+)\s*(分钟|分|小时|时)\s*后/) || lower.match(/in\s+(\d+)\s*(minute|minutes|hour|hours)/);
  if (match) {
    const amount = Number(match[1]);
    const unitText = match[2];
    const minutes = /小时|时|hour/.test(unitText) ? amount * 60 : amount;
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('间隔时间必须是正整数。');
    let target = new Date(now.getTime() + minutes * 60_000);
    const targetWall = zonedParts(target, timeZone);
    target = wallDate(targetWall.year, targetWall.month, targetWall.day, targetWall.hour, targetWall.minute, targetWall.second);
    return build('FREQ=DAILY;COUNT=1', target, `${amount} ${unitText}后执行一次`);
  }

  // 2) 固定间隔："每 30 分钟" / "每2小时" / "every 15 minutes"
  match = text.match(/每\s*(\d+)\s*(分钟|分|小时|时)/) || lower.match(/every\s+(\d+)\s*(minute|minutes|hour|hours)/);
  if (match) {
    const amount = Number(match[1]);
    const unitText = match[2];
    const hours = /小时|时|hour/.test(unitText);
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('间隔时间必须是正整数。');
    const startWall = zonedParts(new Date(now.getTime() + 60_000), timeZone);
    const first = wallDate(startWall.year, startWall.month, startWall.day, startWall.hour, startWall.minute, 0);
    const rule = hours ? `FREQ=HOURLY;INTERVAL=${amount}` : `FREQ=MINUTELY;INTERVAL=${amount}`;
    return build(rule, first, `每 ${amount} ${hours ? '小时' : '分钟'}执行一次`);
  }
  if (/每小时|hourly/.test(lower) || /每小时/.test(text)) {
    const startWall = zonedParts(new Date(now.getTime() + 60_000), timeZone);
    const first = wallDate(startWall.year, startWall.month, startWall.day, startWall.hour, startWall.minute, 0);
    return build('FREQ=HOURLY;INTERVAL=1', first, '每小时执行一次');
  }

  // 3) 绝对日期："2026-11-30 10:00" / "明天 9:00" / "后天"
  match = text.match(/(\d{4})\s*[-/年]\s*(\d{1,2})\s*[-/月]\s*(\d{1,2})/);
  if (match) {
    const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
    const first = wallDate(year, month, day, h, mi);
    // 过去的绝对时刻会被 DSH 的调度引擎拒绝（not_future），这里提前给出中文提示。
    if (isPast(first)) {
      throw new Error(`指定的时间 ${year}-${pad(month)}-${pad(day)} ${pad(h)}:${pad(mi)} 已经过去了，请换一个将来的时间。`);
    }
    return build('FREQ=DAILY;COUNT=1', first, `${year}-${pad(month)}-${pad(day)} ${pad(h)}:${pad(mi)} 执行一次`);
  }
  let offsetDays = 0;
  let dayLabel = '';
  if (/明天|tomorrow/.test(lower) || /明天/.test(text)) { offsetDays = 1; dayLabel = '明天'; }
  else if (/后天/.test(text)) { offsetDays = 2; dayLabel = '后天'; }
  else if (/今晚|今天|tonight|today/.test(lower) || /今晚|今天/.test(text)) { offsetDays = 0; dayLabel = text.includes('今晚') ? '今晚' : '今天'; }
  if (dayLabel !== '') {
    let first = nextDay(today, offsetDays);
    // 今天/今晚若时间点已过，顺延到明天，避免创建后永不触发
    if (offsetDays === 0 && isPast(first)) {
      first = nextDay(today, 1);
      dayLabel = '明天';
    }
    return build('FREQ=DAILY;COUNT=1', first, `${dayLabel} ${pad(h)}:${pad(mi)} 执行一次`);
  }

  // 4) 每周："每周一 10:00" / "工作日 9:30" / "every friday 18:00"
  const weekdays = collectWeekdays(text, lower);
  if ((/每周|每星期|weekly|every\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)/.test(lower) || /每周|每星期/.test(text)) && weekdays.length > 0) {
    let first = at(today);
    let guard = 0;
    while (!weekdays.includes(isoWeekday(first)) && guard < 14) {
      first = nextDay(first, 1);
      guard += 1;
    }
    const labels = weekdays.map((day) => WEEKDAY_CODE[day]).join(',');
    return build(`FREQ=WEEKLY;BYDAY=${labels};INTERVAL=1`, first, `每周 ${weekdays.map((d) => `周${Object.keys(WEEKDAY_CN).find((k) => WEEKDAY_CN[k] === d)}`).join('/')} ${pad(h)}:${pad(mi)} 执行`);
  }
  if (/(工作日|weekday)/.test(lower) || /工作日/.test(text)) {
    let first = at(today);
    let guard = 0;
    while (first.getUTCDay() === 0 || first.getUTCDay() === 6) {
      first = nextDay(first, 1);
      guard += 1;
      if (guard > 14) break;
    }
    return build('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;INTERVAL=1', first, `每个工作日 ${pad(h)}:${pad(mi)} 执行`);
  }

  // 5) 每月："每月1号 10:00" / "monthly on the 15th"
  match = text.match(/(\d{1,2})\s*[号日]/) || lower.match(/(?:on\s+the\s+)?(\d{1,2})(?:st|nd|rd|th)?/);
  if (/每月|monthly/.test(lower) || /每月/.test(text)) {
    const day = match ? Math.min(Math.max(Number(match[1]), 1), 31) : 1;
    let year = today.getUTCFullYear(), month = today.getUTCMonth() + 1;
    let first = wallDate(year, month, Math.min(day, daysInMonth(year, month)), h, mi);
    if (isPast(first)) {
      month += 1;
      if (month > 12) { month = 1; year += 1; }
      first = wallDate(year, month, Math.min(day, daysInMonth(year, month)), h, mi);
    }
    return build(`FREQ=MONTHLY;BYMONTHDAY=${day};INTERVAL=1`, first, `每月 ${day} 号 ${pad(h)}:${pad(mi)} 执行`);
  }

  // 6) 每天 / 给出时间点但没说周期 -> 默认每天
  if (/每天|每日|daily|every\s*day/.test(lower) || /每天|每日/.test(text) || rawTime !== null) {
    let first = at(today);
    if (isPast(first)) first = nextDay(today, 1);
    return build('FREQ=DAILY;INTERVAL=1', first, `每天 ${pad(h)}:${pad(mi)} 执行`);
  }

  throw new Error('看不懂这个时间描述。请换一种说法，例如"每天9点"、"每周五18:00"、"每30分钟"、"明天10点"或"2026-12-01 09:00"。');
}

function targetFor(agent, target) {
  if (target === 'this_session') return { kind: 'session', sessionId: agent.session.id };
  const cwd = agent.session.header?.cwd;
  const agentPreset = agent.ctx.get('agentPresets')?.composedPreset?.(agent.ctx);
  return {
    kind: target,
    create: {
      ...(cwd === undefined ? {} : { cwd }),
      ...(agentPreset === undefined ? {} : { agentPreset }),
    },
  };
}

function readableTask(task) {
  const store = loadModelStore();
  const modelKey = store.tasks[task.id];
  return {
    id: task.id,
    title: task.title,
    prompt: task.prompt,
    rrule: task.rrule,
    scheduledAt: task.scheduledAt,
    target: task.target,
    status: task.status,
    ...(modelKey === undefined ? {} : { modelKey }),
    ...(task.updatedAt === undefined ? {} : { updatedAt: task.updatedAt }),
    ...(task.lastDelivery === undefined ? {} : { lastDelivery: task.lastDelivery }),
  };
}

function ok(value) {
  return { ok: true, ...value };
}

function fail(code, message) {
  return { ok: false, code, message };
}

const TIME_HELP = '自然语言时间描述。支持："每天9点"、"每天早上9:30"、"每周五18:00"、"工作日9:30"、"每月1号10:00"、"每30分钟"、"每2小时"、"30分钟后"、"明天9点"、"2026-12-01 09:00"。';
const TARGET_HELP = '投递目标：this_session=投回当前会话；new_once=首次触发建一个会话并一直复用；new=每次触发都新建会话（默认）。';

const RESULT_SCHEMA = {
  type: 'object',
  properties: {
    ok: { type: 'boolean' },
    code: { type: 'string' },
    message: { type: 'string' },
  },
  required: ['ok'],
};

function renderResult(_args, value) {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }];
}

function tool(name, description, parameters, execute) {
  // 把 DSH 风格的 `required: true` 标记从属性里剥掉，输出规范 JSON Schema
  const properties = {};
  const required = [];
  for (const [key, definition] of Object.entries(parameters)) {
    const { required: isRequired, ...clean } = definition;
    properties[key] = clean;
    if (isRequired === true) required.push(key);
  }
  return {
    name,
    description,
    parameters: {
      type: 'object',
      properties,
      required,
      additionalProperties: false,
    },
    output: { schema: RESULT_SCHEMA, render: renderResult },
    timeoutMs: 60_000,
    execute,
  };
}

function toolDefinitions(schedule) {
  return [
    tool(
      'easy_schedule_create',
      '创建定时任务。用大白话说明什么时候做什么，例如"每周五18:00整理本周待办"。底层使用 DSH 内置调度引擎，任务持久保存，宿主在线时按计划执行。只在用户明确要求创建定时任务时调用。',
      {
        title: { type: 'string', description: '任务名称，用用户语言写，简短说明任务内容。' },
        prompt: { type: 'string', description: '到点执行的完整指令。定时任务执行时你不在场，要把范围、来源、输出要求写清楚。' },
        when: { type: 'string', description: TIME_HELP },
        time_zone: { type: 'string', description: 'IANA 时区，默认 Asia/Shanghai。' },
        target: { type: 'string', enum: ['this_session', 'new_once', 'new'], description: TARGET_HELP },
      },
      async (args, exec) => {
        const agent = exec.agent;
        if (agent === undefined) return fail('no_agent', '这个工具只能在会话里调用。');
        try {
          const timeZone = typeof args.time_zone === 'string' && args.time_zone !== '' ? args.time_zone : DEFAULT_TIME_ZONE;
          const parsed = parseWhen(args.when, timeZone);
          const target = args.target === 'this_session' || args.target === 'new_once' || args.target === 'new' ? args.target : 'new';
          const created = await schedule.create(
            {
              title: String(args.title),
              prompt: String(args.prompt),
              timing: { kind: 'rrule', rrule: parsed.rrule },
              target: targetFor(agent, target),
            },
            agent.session.id,
            exec.signal,
          );
          return ok({
            ...readableTask(created),
            when: parsed.description,
            nextRun: parsed.scheduledWall,
            message: `已创建定时任务「${created.title}」：${parsed.description}。${TARGET_HELP.split('：')[0]}为 ${target}。`,
          });
        } catch (error) {
          return fail('invalid_schedule', error instanceof Error ? error.message : String(error));
        }
      },
    ),
    tool(
      'easy_schedule_list',
      '列出所有定时任务（包括其他会话创建的），按激活状态和下次执行时间排序。',
      {
        active: { type: 'boolean', description: '只列出激活(true)或已暂停(false)的任务；省略列出全部。' },
        limit: { type: 'integer', description: '最多返回条数，默认 50。' },
      },
      async (args) => {
        try {
          const result = await schedule.list({
            ...(typeof args.active === 'boolean' ? { active: args.active } : {}),
            limit: typeof args.limit === 'number' ? args.limit : 50,
          });
          return ok({ tasks: (result.items ?? []).map(readableTask), total: result.total });
        } catch (error) {
          return fail('list_failed', error instanceof Error ? error.message : String(error));
        }
      },
    ),
    tool(
      'easy_schedule_view',
      '查看一个定时任务的完整配置、下次执行时间和最近一次投递记录。',
      { id: { type: 'string', description: '任务 id，可用 easy_schedule_list 获取。' } },
      async (args) => {
        try {
          return ok({ task: readableTask(await schedule.view({ id: String(args.id) })) });
        } catch (error) {
          return fail('view_failed', error instanceof Error ? error.message : String(error));
        }
      },
    ),
    tool(
      'easy_schedule_edit',
      '修改、暂停、恢复或删除一个定时任务。暂停/恢复/删除不需要重新说明时间；改时间时用 when 参数说人话即可。',
      {
        id: { type: 'string', description: '任务 id。' },
        action: { type: 'string', enum: ['pause', 'resume', 'delete', 'update'], description: '要做的操作。' },
        title: { type: 'string', description: '新名称（仅 update）。' },
        prompt: { type: 'string', description: '新的执行指令（仅 update）。' },
        when: { type: 'string', description: `新的执行时间（仅 update）。${TIME_HELP}` },
        time_zone: { type: 'string', description: '配合 when 使用的 IANA 时区，默认 Asia/Shanghai。' },
        target: { type: 'string', enum: ['this_session', 'new_once', 'new'], description: `新的投递目标（仅 update）。${TARGET_HELP}` },
      },
      async (args, exec) => {
        const agent = exec.agent;
        if (agent === undefined && args.action === 'update' && args.target !== undefined) {
          return fail('no_agent', '改成 this_session 需要在会话里调用。');
        }
        try {
          const id = String(args.id);
          if (args.action === 'delete') {
            const deleted = await schedule.edit({ id, action: 'delete' }, agent?.session.id, exec.signal);
            return ok({ deleted, message: `定时任务 ${id} 已删除。` });
          }
          if (args.action === 'pause' || args.action === 'resume') {
            const updated = await schedule.edit(
              { id, action: 'update', patch: { active: args.action === 'resume' } },
              agent?.session.id,
              exec.signal,
            );
            return ok({ task: readableTask(updated), message: `任务已${args.action === 'resume' ? '恢复' : '暂停'}。` });
          }
          const patch = {};
          if (typeof args.title === 'string') patch.title = args.title;
          if (typeof args.prompt === 'string') patch.prompt = args.prompt;
          if (typeof args.when === 'string') {
            const timeZone = typeof args.time_zone === 'string' && args.time_zone !== '' ? args.time_zone : DEFAULT_TIME_ZONE;
            const parsed = parseWhen(args.when, timeZone);
            patch.timing = { kind: 'rrule', rrule: parsed.rrule };
          }
          if (agent !== undefined && (args.target === 'this_session' || args.target === 'new_once' || args.target === 'new')) {
            patch.target = targetFor(agent, args.target);
          }
          if (Object.keys(patch).length === 0) return fail('nothing_to_update', '没有提供要修改的内容。');
          const updated = await schedule.edit({ id, action: 'update', patch }, agent?.session.id, exec.signal);
          return ok({ task: readableTask(updated), message: `任务 ${id} 已更新。` });
        } catch (error) {
          return fail('edit_failed', error instanceof Error ? error.message : String(error));
        }
      },
    ),
    tool(
      'easy_schedule_run',
      '立即执行一次定时任务，不改变原来的计划时间。用于调试提示词或临时要结果。',
      { id: { type: 'string', description: '任务 id。' } },
      async (args, exec) => {
        try {
          const result = await schedule.run({ id: String(args.id) }, exec.signal);
          return ok({ result, message: `任务 ${args.id} 已触发，可到目标会话查看执行结果。` });
        } catch (error) {
          return fail('run_failed', error instanceof Error ? error.message : String(error));
        }
      },
    ),
  ];
}

/** 给浏览器面板用的 RPC：注册到独立的 connection channel（/easy-schedule）。 */
function registerUiRpc(ctx) {
  const connection = ctx.connection;
  if (connection === undefined) return undefined;

  // Connection 服务的 rpc getter 把注册归属绑定到读取它的 Context；
  // 沿原型链找到 getter 并以当前 connection 实例调用，注册才会挂到本插件 fiber。
  let rpc;
  let prototype = connection;
  while (prototype !== null) {
    const descriptor = Object.getOwnPropertyDescriptor(prototype, 'rpc');
    if (descriptor !== undefined) {
      rpc = descriptor.get === undefined ? connection.rpc : descriptor.get.call(connection);
      break;
    }
    prototype = Object.getPrototypeOf(prototype);
  }
  rpc ??= connection.rpc;
  if (rpc === undefined || typeof rpc.handle !== 'function') return undefined;

  return rpc.handle('/easy-schedule', async (endpoint, rawPayload, signal) => {
    try {
      const payload = rawPayload !== null && typeof rawPayload === 'object' ? rawPayload : {};
      let value;
      switch (endpoint) {
        case 'models': {
          // 供 UI 下拉：列出所有可用 provider/model
          const models = [];
          if (ctx.llm !== undefined && typeof ctx.llm.listProviders === 'function') {
            const providers = ctx.llm.listProviders();
            for (const provider of providers) {
              try {
                const list = await ctx.llm.listModels(provider.id);
                for (const model of list) {
                  models.push({
                    key: `${provider.id}::${model.id}`,
                    provider: provider.id,
                    providerLabel: provider.name || provider.id,
                    id: model.id,
                    name: model.name || model.id,
                  });
                }
              } catch {
                // 单个 provider 拉取失败就跳过
              }
            }
          }
          value = { models };
          break;
        }
        case 'list': {
          const result = await ctx.schedule.list({ limit: 200 });
          value = (result.items ?? []).map(readableTask);
          break;
        }
        case 'create': {
          const timeZone = typeof payload.time_zone === 'string' && payload.time_zone !== '' ? payload.time_zone : DEFAULT_TIME_ZONE;
          // UI 传结构化生成好的 rrule；对话/旧客户端仍可传 when 自然语言。
          const fromUi = typeof payload.rrule === 'string' && payload.rrule.trim() !== '';
          const rrule = fromUi ? payload.rrule.trim() : parseWhen(payload.when, timeZone).rrule;
          const create = {};
          if (typeof payload.cwd === 'string' && payload.cwd !== '') create.cwd = payload.cwd;
          if (typeof payload.agentPreset === 'string' && payload.agentPreset !== '') create.agentPreset = payload.agentPreset;
          const targetKind = payload.target === 'new' ? 'new' : 'new_once';
          const created = await ctx.schedule.create(
            {
              title: String(payload.title),
              prompt: String(payload.prompt),
              timing: { kind: 'rrule', rrule },
              target: { kind: targetKind, create },
            },
            undefined,
            signal,
          );
          // 绑定模型：记 taskId→modelKey（UI 回显）+ sessionId→selection（waterfall 用）
          const selection = parseModelKey(payload.modelKey);
          if (selection !== undefined) {
            const store = loadModelStore();
            store.tasks[created.id] = payload.modelKey;
            if (created.target?.sessionId) store.sessions[created.target.sessionId] = selection;
            saveModelStore(store);
          }
          value = {
            task: readableTask(created),
            when: fromUi ? '可视化规则' : parseWhen(payload.when, timeZone).description,
            modelBound: selection !== undefined,
          };
          break;
        }
        case 'update': {
          const patch = {};
          if (typeof payload.title === 'string' && payload.title.trim() !== '') patch.title = payload.title.trim();
          if (typeof payload.prompt === 'string') patch.prompt = payload.prompt;
          const timeZone = typeof payload.time_zone === 'string' && payload.time_zone !== '' ? payload.time_zone : DEFAULT_TIME_ZONE;
          if (typeof payload.rrule === 'string' && payload.rrule.trim() !== '') {
            patch.timing = { kind: 'rrule', rrule: payload.rrule.trim() };
          } else if (typeof payload.when === 'string' && payload.when.trim() !== '') {
            patch.timing = { kind: 'rrule', rrule: parseWhen(payload.when, timeZone).rrule };
          }
          if (payload.target === 'new' || payload.target === 'new_once') {
            patch.target = { kind: payload.target, create: {} };
          }

          // 模型变更也视为一次有效修改
          const hasModelChange = typeof payload.modelKey === 'string';
          if (Object.keys(patch).length === 0 && !hasModelChange) {
            return { ok: false, error: { code: 'nothing_to_update', message: '没有提供要修改的内容' } };
          }

          let updated;
          if (Object.keys(patch).length > 0) {
            updated = await ctx.schedule.edit(
              { id: String(payload.id), action: 'update', patch },
              undefined,
              signal,
            );
          } else {
            // 只有模型变了：读回当前任务
            const catalog = await ctx.schedule.list({ limit: 200 });
            updated = (catalog.items ?? []).find((t) => t.id === String(payload.id)) ?? { id: String(payload.id) };
          }

          // 更新模型映射
          if (hasModelChange) {
            const store = loadModelStore();
            const selection = parseModelKey(payload.modelKey);
            if (selection === undefined) {
              delete store.tasks[payload.id];
            } else {
              store.tasks[payload.id] = payload.modelKey;
              const sid = updated.target?.sessionId;
              if (sid) store.sessions[sid] = selection;
            }
            saveModelStore(store);
          }
          value = readableTask(updated);
          break;
        }
        case 'run':
          value = await ctx.schedule.run({ id: String(payload.id) }, signal);
          break;
        case 'pause':
        case 'resume':
          value = readableTask(await ctx.schedule.edit(
            { id: String(payload.id), action: 'update', patch: { active: endpoint === 'resume' } },
            undefined,
            signal,
          ));
          break;
        case 'delete': {
          value = await ctx.schedule.edit({ id: String(payload.id), action: 'delete' }, undefined, signal);
          const store = loadModelStore();
          delete store.tasks[payload.id];
          saveModelStore(store);
          break;
        }
        default:
          return { ok: false, error: { code: 'unknown_endpoint', message: `未知的操作：${endpoint}` } };
      }
      return { ok: true, value };
    } catch (error) {
      return { ok: false, error: { code: 'rpc_error', message: error instanceof Error ? error.message : String(error) } };
    }
  });
}

export const name = 'easy-schedule';

// 顶层 inject 声明插件依赖：这些服务由官方 web bundle 提供。
// 声明后 ctx 上直接挂有这些服务，且注册归属到本插件的 fiber——
// 这是 rpc.handle / webServer.register 能成功挂载前置条件。
export const inject = ['schedule', 'tools', 'connection', 'webServer', 'llm'];

export function apply(ctx) {
  // 1) 对话里用的 agent 工具
  const disposers = toolDefinitions(ctx.schedule).map((definition) => ctx.tools.register(definition));
  ctx.effect(() => () => {
    for (const dispose of disposers) {
      if (typeof dispose === 'function') dispose();
    }
  }, 'dsh-easy-schedule: tools');

  // 2) 定时任务指定模型：schedule 解析 agent 后，按 sessionId 写入模型选择。
  //    不自己造 agent，复用内置 resolveAgent 的完整流程，只加一行 durable selection。
  ctx.on('schedule/resolve-agent', async (sessionId, next) => {
    const selection = loadModelStore().sessions[String(sessionId)];
    if (selection === undefined) return next();
    const agent = await next();
    if (agent?.model !== undefined && typeof agent.model.select === 'function') {
      agent.model.select(selection);
    }
    return agent;
  });

  // 3) 浏览器面板用的 RPC channel
  const disposeRpc = registerUiRpc(ctx);
  if (typeof disposeRpc === 'function') ctx.effect(() => () => disposeRpc());
}
