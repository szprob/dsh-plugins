# dsh-credit-dashboard · 积分总览

一个 DSH 侧栏面板，把本机登录的 **Trae / WorkBuddy / Qoder** 三家模型供应商的
账号余额与今日签到状态以列表形式展示，一眼看清每家的情况。

## 展示内容

以三张卡片纵向列出，每张卡片包含：

- 品牌标识、平台名、当前账号
- 今日签到状态（已签到 / 未签到）
- 可用余额；WorkBuddy 另显示连续签到天数
- 其他账号的签到状态与余额（灰色小圆点表示签到情况）

顶部只有更新时间和手动刷新按钮，每 5 分钟自动刷新。没有跨平台的汇总数字。

## 数据来源

余额与签到来自各 connect 插件的同源 `/usage` 接口，
`/account-credits` 只作多账号余额补充，**全部只读**，不触发签到、不改配置。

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
