# dsh-credit-dashboard · 积分总览

一个 DSH 侧栏面板，把本机登录的 **Trae / WorkBuddy / Qoder** 三家模型供应商的
余额、今日签到状态和今日消耗估算聚合到一处，一眼看完。

## 功能

- 顶部三块总览：总余额、今日签到（x/3）、今日消耗（估算）
- 每张卡片显示：当前账号余额、签到状态、连续签到天数、账号池每个账号的签到与余额
- 每 5 分钟自动刷新，也可手动点「刷新」
- 签到与余额来自各 connect 插件的 `/usage` 接口，**只读**，不触发签到、不改配置

## 今日消耗是怎么来的

三家上游接口都没有直接提供「当日消耗」字段（Trae 的 `consumed` 是累计值，
WorkBuddy 的 `turnCredits` 是本会话轮数，Qoder 没有对应字段）。面板用本地
余额下降来估算：每 5 分钟记一次总余额，当天相邻两次采样之间的下降累加即为
当日消耗。首次打开时没有历史，显示「—」，采样几次后才有数值。

这个数字会受余额包到账、切换账号等因素影响，仅作参考，准确消耗以各平台为准。

## 依赖

需要先安装并登录这三个 connect 插件中的至少一个：

- `dsh-connect-trae`
- `dsh-connect-workbuddy`
- `@dmh2002/dsh-connect-qoder`

没装或没登录的那一卡会显示「无数据 / 未登录」，不影响其他卡。

## 安装

```sh
dsh plugin --profile desktop add "path:/Users/songze/git/dsh-plugins/packages/dsh-credit-dashboard"
```

装完刷新页面即可在左侧活动栏看到「积分总览」图标。
