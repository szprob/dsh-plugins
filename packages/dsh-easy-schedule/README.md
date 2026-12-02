# dsh-easy-schedule

WorkBuddy / Qoder 风格的定时任务插件：用自然语言创建定时任务，底层复用 DSH 内置 schedule 服务。带侧边栏管理面板。

## 安装

```sh
dsh plugin --profile desktop add /Users/songze/projects/dsh-easy-schedule
```

安装后**重启 DSH**一次，让客户端面板注册进来（Host 工具是热加载的，但界面模块清单在启动时构建）。

## 两种用法

### 1. 界面

左侧活动栏「定时任务」时钟图标 → 主工作区面板：

- 列出 / 新建 / 立即运行 / 暂停 / 恢复 / 删除
- 新建时填：任务名称、什么时候执行（大白话）、执行指令、投递目标、时区

### 2. 对话

新开会话直接说：

> 创建一个每天 9 点的任务：只读检查工作区当天的 git 改动，输出已完成/待办/阻塞项。

> 每周五 18:00 生成周报草稿，保存到工作区。

> 30 分钟后提醒我检查部署。

> 把每天 9 点那条任务改成工作日 9:30。

Agent 会调用 `easy_schedule_create` / `easy_schedule_list` / `easy_schedule_view` / `easy_schedule_edit` / `easy_schedule_run`。

## 支持的时间说法

每天、每周（含工作日）、每月、单次（明天/今晚/日期/ N 分钟后）、间隔（每 N 分钟/小时）。详见 `docs/DETAIL.md`。

几点约定：

- **「今天/今晚」+ 已过去的时间点会自动顺延到明天**，不会生成一个永远不会触发的任务。
- **绝对日期必须是将来**：写 `2020-01-01 09:00` 这类过去的时刻会被直接拒绝，并提示换一个将来的时间。
- 时间按 `time_zone`（默认 `Asia/Shanghai`）解释，非东八区同样正确。

## 存储

所有任务都存在 DSH 内置 schedule 里，官方「自动化任务」页面能看到同一批任务。宿主需在线才会触发。

任务指定的模型另存在 `~/.dsh/profiles/<profile>/easy-schedule-models.json`（`taskId → provider::model` 映射），由 dsh-cloud-sync 随「应用状态」一起备份。

## 开发

```sh
node tests/parse-when.mjs   # 时间解析回归测试
```
