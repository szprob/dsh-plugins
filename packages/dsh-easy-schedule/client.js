/**
 * dsh-easy-schedule · 浏览器半边
 *
 * 在左侧活动栏注册一个时钟图标，点开后主工作区显示定时任务面板：
 * 列出 / 新建 / 立即运行 / 暂停 / 恢复 / 删除。所有操作走本插件的
 * Connection RPC channel（/easy-schedule），由 Host 调内置 schedule 服务。
 *
 * 用宿主主题 token 上色，不 require 任何宿主 Client 包；工厂顶层无副作用。
 */
window.__ModuleLoader__.load({
  id: 'dsh-easy-schedule',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useCallback } = React;

    const PANEL_ID = 'easy-schedule-tasks';
    const CHANNEL = '/easy-schedule';
    const DEFAULT_ZONE = 'Asia/Shanghai';

    // ---------- 样式：全部用宿主 token，组件卸载即消失 ----------
    const css = `
.eschedule{box-sizing:border-box;display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden;color:var(--dsw-alias-label-primary,#e6e6e6)}
.eschedule *{box-sizing:border-box}
.eschedule-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:20px 24px 12px}
.eschedule-title{display:flex;flex-direction:column;gap:2px}
.eschedule-title strong{font-size:18px;font-weight:650;line-height:24px}
.eschedule-title span{font-size:12px;color:var(--dsw-alias-label-tertiary,#8b8f98)}
.eschedule-body{flex:1;min-height:0;overflow:auto;padding:4px 24px 28px}
.eschedule-bar{display:flex;align-items:center;gap:8px;margin:8px 0 16px}
.eschedule-bar input{flex:1;min-width:0;height:32px;padding:0 10px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));border-radius:8px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.03));color:inherit;font:13px/1.4 inherit;outline:none}
.eschedule-bar input::placeholder{color:var(--dsw-alias-label-tertiary,#8b8f98)}
.eschedule-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:32px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));border-radius:8px;background:var(--dsw-alias-bg-layer-3,rgba(255,255,255,.06));color:inherit;font:13px/1 inherit;cursor:pointer;white-space:nowrap}
.eschedule-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(255,255,255,.1))}
.eschedule-btn:disabled{opacity:.5;cursor:default}
.eschedule-btn.primary{border-color:transparent;background:var(--dsw-alias-state-business-primary,#4b7cff);color:#fff}
.eschedule-btn.danger{color:var(--dsw-alias-state-error-primary,#ef7272)}
.eschedule-empty{padding:48px 12px;text-align:center;color:var(--dsw-alias-label-tertiary,#8b8f98);font-size:13px}
.eschedule-card{padding:14px 16px;margin-bottom:10px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));border-radius:12px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.035))}
.eschedule-card-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
.eschedule-name{font-size:14px;font-weight:600;line-height:20px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.eschedule-badge{display:inline-flex;align-items:center;padding:1px 7px;border-radius:999px;font-size:11px;line-height:16px;background:var(--dsw-alias-bg-layer-3,rgba(255,255,255,.08));color:var(--dsw-alias-label-secondary,#b6bac2)}
.eschedule-badge.active{background:rgba(69,212,131,.14);color:#45d483}
.eschedule-badge.paused{background:rgba(210,153,34,.14);color:#d29922}
.eschedule-meta{display:flex;flex-wrap:wrap;gap:6px 14px;margin-top:8px;font-size:12px;color:var(--dsw-alias-label-tertiary,#8b8f98)}
.eschedule-prompt{margin-top:8px;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary,#b6bac2);white-space:pre-wrap;word-break:break-word;max-height:80px;overflow:hidden}
.eschedule-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}
.eschedule-actions .eschedule-btn{height:28px;padding:0 10px;font-size:12px}
.eschedule-form{display:flex;flex-direction:column;gap:12px;padding:16px;margin:8px 0 16px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));border-radius:12px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.035))}
.eschedule-form-title{font-size:14px;font-weight:650;padding-bottom:2px;color:var(--dsw-alias-label-primary,#e6e6e6)}
.eschedule-schedule{display:flex;flex-direction:column;gap:10px;padding:12px;border-radius:8px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.02))}
.eschedule-check{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--dsw-alias-label-secondary,#b6bac2);cursor:pointer}
.eschedule-time-readonly{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;padding:10px 12px;border-radius:8px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.02))}
.eschedule-time-label{font-size:12px;color:var(--dsw-alias-label-tertiary,#8b8f98)}
.eschedule-time-value{font-size:13px;color:var(--dsw-alias-label-primary,#e6e6e6);flex:1;min-width:0}
.eschedule-time-readonly .eschedule-btn{height:26px;padding:0 10px;font-size:12px}
.eschedule-weekdays{display:flex;flex-wrap:wrap;gap:6px}
.eschedule-day{min-width:32px;height:30px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));border-radius:8px;background:var(--dsw-alias-bg-layer-2,rgba(255,255,255,.03));color:inherit;font-size:12px;cursor:pointer}
.eschedule-day.on{border-color:var(--dsw-alias-state-business-primary,#4b7cff);background:var(--dsw-alias-state-business-tertiary,rgba(75,124,255,.16));color:var(--dsw-alias-state-business-primary,#4b7cff);font-weight:600}
.eschedule-inline{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--dsw-alias-label-secondary,#b6bac2)}
.eschedule-inline select,.eschedule-num{height:32px;padding:0 8px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));border-radius:8px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.02));color:inherit;font-size:13px}
.eschedule-num{width:72px}
.eschedule-field{display:flex;flex-direction:column;gap:5px;font-size:12px;color:var(--dsw-alias-label-secondary,#b6bac2)}
.eschedule-field input,.eschedule-field textarea,.eschedule-field select{width:100%;padding:8px 10px;border:.5px solid var(--dsw-alias-border-l2,rgba(255,255,255,.1));border-radius:8px;background:var(--dsw-alias-bg-layer-1,rgba(255,255,255,.02));color:inherit;font:13px/1.5 inherit;outline:none;resize:vertical}
.eschedule-field input:focus,.eschedule-field textarea:focus{border-color:var(--dsw-alias-state-business-primary,#4b7cff)}
.eschedule-hint{font-size:11px;line-height:1.5;color:var(--dsw-alias-label-tertiary,#8b8f98)}
.eschedule-error{padding:8px 10px;border-radius:8px;background:rgba(239,114,114,.12);color:var(--dsw-alias-state-error-primary,#ef7272);font-size:12px}
.eschedule-toast{position:absolute;left:50%;bottom:24px;transform:translateX(-50%);padding:8px 16px;border-radius:8px;background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-3,#2a2a2a));color:inherit;font-size:12px;box-shadow:0 8px 24px rgba(0,0,0,.28);z-index:20}
`;

    // 隐藏官方「自动化任务」侧栏入口（@deepseek-ai/dsh-client-ui-schedule 的
    // sidebar.panellist 行，id=schedules，aria-label=自动化任务）。只隐藏导航行，
    // 官方插件的会话卡片 / 详情面板 / 后端调度服务都不受影响。
    // 用 [class*="panelEntry"] 匹配行容器，避开宿主每次构建都会变的哈希类名。
    const HIDE_OFFICIAL_SCHEDULE_CSS =
      'div[class*="panelEntry"]:has(button[aria-label="自动化任务"]){display:none!important}';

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
        h('circle', { cx: 12, cy: 12, r: 9 }),
        h('path', { d: 'M12 7v5l3.5 2' }),
      ));
    }

    function fmtTime(iso) {
      if (!iso) return '';
      try {
        const d = new Date(iso);
        return d.toLocaleString('zh-CN', {
          timeZone: DEFAULT_ZONE, month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', hour12: false,
        });
      } catch { return String(iso); }
    }

    function fmtRule(rrule) {
      if (!rrule) return '';
      const text = String(rrule);
      const line = text.split('\n').find((l) => l.startsWith('RRULE:')) || '';
      const freq = (line.match(/FREQ=([A-Z]+)/) || [])[1] || '';
      const parts = { DAILY: '每天', WEEKLY: '每周', MONTHLY: '每月', HOURLY: '每小时', MINUTELY: '每分钟', YEARLY: '每年' };
      const byday = (line.match(/BYDAY=([A-Z,]+)/) || [])[1];
      const bymonthday = (line.match(/BYMONTHDAY=(\d+)/) || [])[1];
      const interval = (line.match(/INTERVAL=(\d+)/) || [])[1];
      let out = parts[freq] || freq || '自定义';
      if (freq === 'HOURLY' || freq === 'MINUTELY') {
        if (interval && Number(interval) > 1) out = `每 ${interval} ${freq === 'HOURLY' ? '小时' : '分钟'}`;
      }
      if (byday) {
        const names = { MO: '一', TU: '二', WE: '三', TH: '四', FR: '五', SA: '六', SU: '日' };
        out += ' 周' + byday.split(',').map((d) => names[d] || d).join('/');
      }
      if (bymonthday) out += ` ${bymonthday} 号`;

      // 时间：优先 RRULE 里的 BYHOUR/BYMINUTE（官方 UI 建的），否则取 DTSTART 的墙上时间（本插件建的）
      const p2 = (n) => String(n).padStart(2, '0');
      let time = '';
      const byhour = (line.match(/BYHOUR=(\d+)/) || [])[1];
      const byminute = (line.match(/BYMINUTE=(\d+)/) || [])[1];
      if (byhour !== undefined) {
        time = p2(Number(byhour)) + ':' + p2(Number(byminute || 0));
      } else if (freq === 'DAILY' || freq === 'WEEKLY' || freq === 'MONTHLY') {
        const dt = text.match(/DTSTART(?:;[^:]*)?:\d{8}T(\d{2})(\d{2})/);
        if (dt) time = dt[1] + ':' + dt[2];
      }
      if (time) out += ' ' + time;

      const count = (line.match(/COUNT=(\d+)/) || [])[1];
      if (count === '1') out = '单次 · ' + out;
      return out;
    }

    // ---------- 可视化时间 → RRULE ----------
    const WEEKDAYS = [
      { code: 'MO', label: '一' }, { code: 'TU', label: '二' }, { code: 'WE', label: '三' },
      { code: 'TH', label: '四' }, { code: 'FR', label: '五' }, { code: 'SA', label: '六' }, { code: 'SU', label: '日' },
    ];
    const pad = (n) => String(n).padStart(2, '0');

    // 从现有 rrule 反解出可视化表单状态；解析不了就退回默认值。
    function rruleToSchedule(rrule, fallback = {}) {
      const base = { kind: 'daily', time: '09:00', weekdays: ['MO'], monthDay: '1', every: '30', onceDate: '', ...fallback };
      if (typeof rrule !== 'string' || rrule === '') return base;
      const line = rrule.split('\n').find((l) => l.startsWith('RRULE:')) || '';
      const get = (k) => (line.match(new RegExp(k + '=([^;]+)')) || [])[1];
      const freq = get('FREQ') || '';
      if (freq === 'WEEKLY') {
        base.kind = 'weekly';
        const bd = get('BYDAY');
        if (bd) base.weekdays = bd.split(',').filter((d) => WEEKDAYS.some((w) => w.code === d));
        else base.weekdays = ['MO'];
      } else if (freq === 'MONTHLY') { base.kind = 'monthly'; base.monthDay = get('BYMONTHDAY') || '1'; }
      else if (freq === 'HOURLY') { base.kind = 'every'; base.every = get('INTERVAL') || '1'; base.unit = 'hour'; }
      else if (freq === 'MINUTELY') { base.kind = 'every'; base.every = get('INTERVAL') || '30'; base.unit = 'minute'; }
      else if (get('COUNT') === '1') {
        base.kind = 'once';
        const dt = rrule.match(/DTSTART(?:;[^:]*)?:(\d{8})T(\d{4})/);
        if (dt) base.onceDate = `${dt[1].slice(0,4)}-${dt[1].slice(4,6)}-${dt[1].slice(6,8)}T${dt[2].slice(0,2)}:${dt[2].slice(2)}`;
      } else if (freq === 'DAILY') base.kind = 'daily';

      // 时间：优先 DTSTART 的墙上时间
      const dt2 = rrule.match(/DTSTART(?:;[^:]*)?:\d{8}T(\d{2})(\d{2})/);
      if (dt2 && (base.kind === 'daily' || base.kind === 'weekly' || base.kind === 'monthly')) {
        base.time = `${dt2[1]}:${dt2[2]}`;
      }
      return base;
    }

    // 把可视化表单状态编译成两行 RRULE（DTSTART 用本地墙上时间 + TZID）。
    function scheduleToRrule(s, timeZone) {
      const tz = timeZone || DEFAULT_ZONE;
      const [hh, mm] = (s.time || '09:00').split(':').map(Number);
      const dtstart = (date, time) => `DTSTART;TZID=${tz}:${date.replace(/-/g, '')}T${time.replace(':', '')}00`;
      const today = new Date();
      const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

      if (s.kind === 'once') {
        const d = (s.onceDate || `${local(today)}T09:00`);
        const [date, time] = d.split('T');
        return `${dtstart(date, time || '09:00')}\nRRULE:FREQ=DAILY;COUNT=1`;
      }
      if (s.kind === 'every') {
        const n = Math.max(1, Number(s.every) || 1);
        const freq = s.unit === 'hour' ? 'HOURLY' : 'MINUTELY';
        const now = new Date();
        const t = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
        return `${dtstart(local(now), t)}\nRRULE:FREQ=${freq};INTERVAL=${n}`;
      }
      if (s.kind === 'weekly') {
        const days = s.weekdays.length ? s.weekdays : ['MO'];
        // DTSTART 取下一个匹配的星期几，避免起点落在非执行日
        const target = days.map((d) => WEEKDAYS.findIndex((w) => w.code === d)).sort((a,b)=>a-b)[0];
        const d = new Date(today);
        const cur = (d.getDay() + 6) % 7;
        d.setDate(d.getDate() + ((target - cur + 7) % 7));
        return `${dtstart(local(d), s.time)}\nRRULE:FREQ=WEEKLY;BYDAY=${days.join(',')};INTERVAL=1`;
      }
      if (s.kind === 'monthly') {
        const day = Math.min(31, Math.max(1, Number(s.monthDay) || 1));
        const d = new Date(today.getFullYear(), today.getMonth(), day);
        return `${dtstart(local(d), s.time)}\nRRULE:FREQ=MONTHLY;BYMONTHDAY=${day};INTERVAL=1`;
      }
      // daily
      return `${dtstart(local(today), s.time)}\nRRULE:FREQ=DAILY;INTERVAL=1`;
    }

    function TaskCard({ task, busy, onRun, onToggle, onDelete, onEdit }) {
      const status = task.status === 'active' ? 'active' : task.status === 'paused' ? 'paused' : '';
      const label = status === 'active' ? '运行中' : status === 'paused' ? '已暂停' : '已结束';
      const target = task.target?.kind === 'session' ? '当前会话' : task.target?.kind === 'new' ? '每次新会话' : '复用新会话';
      return h('div', { className: 'eschedule-card' },
        h('div', { className: 'eschedule-card-head' },
          h('div', { className: 'eschedule-name' }, task.title || '(未命名任务)'),
          h('span', { className: 'eschedule-badge ' + status }, label),
        ),
        h('div', { className: 'eschedule-meta' },
          h('span', null, '⏱ ' + (fmtRule(task.rrule) || '自定义规则')),
          task.scheduledAt ? h('span', null, '下次 ' + fmtTime(task.scheduledAt)) : null,
          h('span', null, '📮 ' + target),
          task.modelKey
            ? h('span', null, '🤖 ' + String(task.modelKey).split('::').pop())
            : null,
        ),
        task.prompt ? h('div', { className: 'eschedule-prompt' }, task.prompt) : null,
        h('div', { className: 'eschedule-actions' },
          h('button', { className: 'eschedule-btn', disabled: busy, onClick: () => onEdit(task) }, '编辑'),
          h('button', { className: 'eschedule-btn', disabled: busy || status !== 'active', onClick: () => onRun(task) }, '立即运行'),
          status === 'active'
            ? h('button', { className: 'eschedule-btn', disabled: busy, onClick: () => onToggle(task, false) }, '暂停')
            : status === 'paused'
              ? h('button', { className: 'eschedule-btn', disabled: busy, onClick: () => onToggle(task, true) }, '恢复')
              : null,
          h('button', { className: 'eschedule-btn danger', disabled: busy, onClick: () => onDelete(task) }, '删除'),
        ),
      );
    }

    // create 与 edit 共用一个表单。editing 传入原任务时预填字段。
    function TaskForm({ editing, onCancel, onSubmit, busy, models }) {
      const isEdit = editing !== undefined && editing !== null;
      const targetKind = isEdit && editing.target?.kind === 'new' ? 'new' : 'new_once';
      const [title, setTitle] = useState(isEdit ? (editing.title || '') : '');
      const [prompt, setPrompt] = useState(isEdit ? (editing.prompt || '') : '');
      const [target, setTarget] = useState(targetKind);
      const [timeZone, setTimeZone] = useState(DEFAULT_ZONE);
      const [changeTime, setChangeTime] = useState(false); // 编辑时是否展开时间修改
      const [schedule, setSchedule] = useState(() => rruleToSchedule(isEdit ? editing.rrule : ''));
      const [modelKey, setModelKey] = useState(isEdit && editing.modelKey ? editing.modelKey : '');

      const setS = (patch) => setSchedule((prev) => ({ ...prev, ...patch }));

      return h('form', {
        className: 'eschedule-form',
        onSubmit: (e) => {
          e.preventDefault();
          const payload = { title, prompt, target, time_zone: timeZone };
          // 新建总传 rrule；编辑只有展开并修改了时间才传
          if (!isEdit || changeTime) payload.rrule = scheduleToRrule(schedule, timeZone);
          if (modelKey) payload.modelKey = modelKey;
          if (isEdit) payload.id = editing.id;
          onSubmit(payload, isEdit);
        },
      },
        h('div', { className: 'eschedule-form-title' }, isEdit ? '编辑任务' : '新建任务'),
        h('label', { className: 'eschedule-field' }, '任务名称',
          h('input', { value: title, onChange: (e) => setTitle(e.target.value), placeholder: '例如：每日工作交接', required: true })),

        // ---- 时间：编辑时先只读展示当前规则，需要改时再展开可视化控件 ----
        isEdit && !changeTime
          ? h('div', { className: 'eschedule-time-readonly' },
            h('span', { className: 'eschedule-time-label' }, '执行时间'),
            h('span', { className: 'eschedule-time-value' },
              (fmtRule(editing.rrule) || '自定义规则'),
              // ScheduleCatalogEntry 只有 UTC 的 scheduledAt，没有本地时间字段，
              // 所以这里统一走 fmtTime 换算到默认时区。
              editing.scheduledAt ? ' · 下次 ' + fmtTime(editing.scheduledAt) : '',
            ),
            h('button', { type: 'button', className: 'eschedule-btn', onClick: () => setChangeTime(true) }, '修改时间'),
          )
          : null,
        (!isEdit || changeTime)
          ? h('div', { className: 'eschedule-schedule' },
            h('label', { className: 'eschedule-field' }, '执行频率',
              h('select', { value: schedule.kind, onChange: (e) => setS({ kind: e.target.value }) },
                h('option', { value: 'daily' }, '每天'),
                h('option', { value: 'weekly' }, '每周（可选星期）'),
                h('option', { value: 'monthly' }, '每月某日'),
                h('option', { value: 'every' }, '每隔 N 分钟/小时'),
                h('option', { value: 'once' }, '仅一次（指定日期时间）'),
              )),
            (schedule.kind === 'daily' || schedule.kind === 'weekly' || schedule.kind === 'monthly')
              ? h('label', { className: 'eschedule-field' }, '执行时间',
                h('input', { type: 'time', value: schedule.time, onChange: (e) => setS({ time: e.target.value }) }))
              : null,
            schedule.kind === 'weekly'
              ? h('div', { className: 'eschedule-field' }, '星期（可多选）',
                h('div', { className: 'eschedule-weekdays' },
                  WEEKDAYS.map((w) => {
                    const on = schedule.weekdays.includes(w.code);
                    return h('button', {
                      type: 'button', key: w.code,
                      className: 'eschedule-day' + (on ? ' on' : ''),
                      onClick: () => setS({
                        weekdays: on
                          ? schedule.weekdays.filter((d) => d !== w.code)
                          : [...schedule.weekdays, w.code].sort((a, b) => WEEKDAYS.findIndex((x) => x.code === a) - WEEKDAYS.findIndex((x) => x.code === b)),
                      }),
                    }, w.label);
                  }),
                ))
              : null,
            schedule.kind === 'monthly'
              ? h('label', { className: 'eschedule-field' }, '每月第几天（1-31）',
                h('input', { type: 'number', min: '1', max: '31', value: schedule.monthDay, onChange: (e) => setS({ monthDay: e.target.value }) }))
              : null,
            schedule.kind === 'every'
              ? h('div', { className: 'eschedule-inline' },
                h('span', null, '每'),
                h('input', { type: 'number', min: '1', value: schedule.every, onChange: (e) => setS({ every: e.target.value }), className: 'eschedule-num' }),
                h('select', { value: schedule.unit || 'minute', onChange: (e) => setS({ unit: e.target.value }) },
                  h('option', { value: 'minute' }, '分钟'),
                  h('option', { value: 'hour' }, '小时'),
                ))
              : null,
            schedule.kind === 'once'
              ? h('label', { className: 'eschedule-field' }, '日期和时间',
                h('input', { type: 'datetime-local', value: schedule.onceDate, onChange: (e) => setS({ onceDate: e.target.value }) }))
              : null,
            h('span', { className: 'eschedule-hint' }, '预览：' + fmtRule(scheduleToRrule(schedule, timeZone))),
            isEdit && changeTime
              ? h('button', { type: 'button', className: 'eschedule-btn', onClick: () => setChangeTime(false) }, '取消修改时间')
              : null,
          )
          : null,

        h('label', { className: 'eschedule-field' }, '执行指令',
          h('textarea', { value: prompt, onChange: (e) => setPrompt(e.target.value), rows: 4, placeholder: '到点要做什么？写清楚范围、来源和输出要求。', required: true })),
        h('label', { className: 'eschedule-field' }, '投递目标',
          h('select', { value: target, onChange: (e) => setTarget(e.target.value) },
            h('option', { value: 'new_once' }, '复用同一个新会话（推荐）'),
            h('option', { value: 'new' }, '每次触发新建会话'),
          )),
        // ---- Agent 预设 / 模型（可选） ----
        Array.isArray(models) && models.length
          ? h('label', { className: 'eschedule-field' }, '执行模型（可选，默认当前模型）',
            h('select', { value: modelKey, onChange: (e) => setModelKey(e.target.value) },
              h('option', { value: '' }, '默认（跟随会话）'),
              models.map((m) => h('option', { key: m.key, value: m.key }, (m.providerLabel ? m.providerLabel + ' · ' : '') + m.name)),
            ),
            h('span', { className: 'eschedule-hint' }, '新会话在首次执行时套用该模型；复用会话会在下次执行时切换。')
          )
          : null,
        h('label', { className: 'eschedule-field' }, '时区',
          h('input', { value: timeZone, onChange: (e) => setTimeZone(e.target.value), placeholder: DEFAULT_ZONE })),
        h('div', { className: 'eschedule-actions' },
          h('button', { type: 'submit', className: 'eschedule-btn primary', disabled: busy }, isEdit ? '保存修改' : '创建任务'),
          h('button', { type: 'button', className: 'eschedule-btn', onClick: onCancel, disabled: busy }, '取消'),
        ),
      );
    }

    function Panel({ call }) {
      const [tasks, setTasks] = useState([]);
      const [models, setModels] = useState([]);
      const [loading, setLoading] = useState(true);
      const [error, setError] = useState('');
      const [toast, setToast] = useState('');
      const [creating, setCreating] = useState(false);
      const [editing, setEditing] = useState(null);
      const [busy, setBusy] = useState(false);

      // 拉一次模型列表供下拉用（失败不影响主体）
      useEffect(() => {
        call('models', {}).then((r) => { if (r && Array.isArray(r.models)) setModels(r.models); }).catch(() => {});
      }, [call]);

      const refresh = useCallback(async () => {
        setLoading(true);
        setError('');
        try {
          const list = await call('list', {});
          setTasks(Array.isArray(list) ? list : []);
        } catch (e) {
          setError(e instanceof Error ? e.message : String(e));
        } finally {
          setLoading(false);
        }
      }, [call]);

      useEffect(() => { refresh(); }, [refresh]);

      const notify = (msg) => { setToast(msg); setTimeout(() => setToast(''), 2600); };

      const run = async (task) => {
        setBusy(true);
        try { await call('run', { id: task.id }); notify('已触发：' + task.title); }
        catch (e) { setError(e.message || String(e)); }
        finally { setBusy(false); }
      };
      const toggle = async (task, active) => {
        setBusy(true);
        try { await call(active ? 'resume' : 'pause', { id: task.id }); notify(active ? '已恢复' : '已暂停'); await refresh(); }
        catch (e) { setError(e.message || String(e)); }
        finally { setBusy(false); }
      };
      const remove = async (task) => {
        if (!window.confirm(`确定删除定时任务「${task.title}」吗？`)) return;
        setBusy(true);
        try { await call('delete', { id: task.id }); notify('已删除：' + task.title); await refresh(); }
        catch (e) { setError(e.message || String(e)); }
        finally { setBusy(false); }
      };
      const create = async (input) => {
        if (!input.title.trim() || !input.prompt.trim() || !(input.rrule || input.when)) return;
        setBusy(true);
        try {
          const result = await call('create', input);
          notify('已创建：' + result?.when);
          setCreating(false);
          await refresh();
        } catch (e) { setError(e.message || String(e)); }
        finally { setBusy(false); }
      };
      const update = async (input, isEdit) => {
        if (!isEdit) return create(input);
        if (!input.id || !input.title.trim() || !input.prompt.trim()) return;
        setBusy(true);
        try {
          await call('update', input);
          notify('已保存修改');
          setEditing(null);
          await refresh();
        } catch (e) { setError(e.message || String(e)); }
        finally { setBusy(false); }
      };

      return h('div', { className: 'eschedule' },
        h('style', null, css),
        h('div', { className: 'eschedule-head' },
          h('div', { className: 'eschedule-title' },
            h('strong', null, '定时任务'),
            h('span', null, '用大白话安排任务，到点自动执行'),
          ),
          h('button', {
            className: 'eschedule-btn primary',
            onClick: () => { setEditing(null); setCreating((v) => !v); },
          }, creating ? '关闭' : '＋ 新建任务'),
        ),
        h('div', { className: 'eschedule-body' },
          error ? h('div', { className: 'eschedule-error' }, error) : null,
          creating
            ? h(TaskForm, { models, onSubmit: update, onCancel: () => setCreating(false), busy })
            : editing
              ? h(TaskForm, { models, editing, onSubmit: update, onCancel: () => setEditing(null), busy })
              : null,
          loading
            ? h('div', { className: 'eschedule-empty' }, '加载中…')
            : tasks.length === 0
              ? h('div', { className: 'eschedule-empty' }, '还没有定时任务。点右上角「新建任务」，或在会话里说「每天 9 点做……」。')
              : tasks.map((t) => h(TaskCard, {
                key: t.id, task: t, busy,
                onRun: run, onToggle: toggle, onDelete: remove,
                onEdit: (task) => { setCreating(false); setEditing(task); },
              })),
        ),
        toast ? h('div', { className: 'eschedule-toast' }, toast) : null,
      );
    }

    return {
      inject: ['slots', 'connection'],
      apply(ctx) {
        const rpc = ctx.connection?.rpc;
        const call = async (endpoint, payload) => {
          if (rpc === undefined || typeof rpc.call !== 'function') throw new Error('RPC 通道不可用');
          const res = await rpc.call(CHANNEL, endpoint, payload ?? {});
          if (res?.ok === true) return res.value;
          throw new Error(res?.error?.message ?? '操作失败');
        };

        // 全局注入隐藏样式：即使本插件面板没打开，官方侧栏入口也保持隐藏。
        ctx.effect(() => {
          if (typeof document === 'undefined') return;
          const tag = document.createElement('style');
          tag.dataset.plugin = 'dsh-easy-schedule';
          tag.dataset.purpose = 'hide-official-schedule-nav';
          tag.textContent = HIDE_OFFICIAL_SCHEDULE_CSS;
          document.head.appendChild(tag);
          return () => tag.remove();
        }, 'dsh-easy-schedule: hide official schedule nav');

        ctx.effect(() => {
          const offPanel = ctx.slots.inject('main', () => ctx.slots.register({
            name: 'main',
            key: PANEL_ID,
            inject: () => ({ call }),
          }, Panel));
          const offIcon = ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 18,
            label: () => '定时任务',
          }, Icon));
          return () => { offPanel?.(); offIcon?.(); };
        }, 'dsh-easy-schedule: panel + sidebar entry');
      },
    };
  },
});
