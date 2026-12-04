# dsh-credit-dashboard · 积分总览

一个 DSH 侧栏面板，把本机登录的 **Trae / WorkBuddy / Qoder** 三家模型供应商的
账号余额与今日签到状态以列表形式展示，一眼看清每家的情况。

## 展示内容

按平台 × 区域分组（共 5 张卡），每个账号一行平铺展示：

- Trae：国内版
- WorkBuddy：国内版 + 海外版（同一插件的 `?region=global`）
- Qoder：国内版 + 海外版
- 每家卡片头部显示平台名与连续签到天数（若有），一个 ⚙ 设置按钮打开该插件设置页
- 每个账号：账号名、是否当前使用（蓝色标记）、今日签到状态、可用余额

顶部只有更新时间和手动刷新按钮，每 5 分钟自动刷新。没有跨平台的汇总数字。

## 打开速度

面板首次打开会先显示本地缓存（最多 6 小时有效），后台再静默刷新，因此点进去是秒开，
不会卡在三家接口返回上（Trae /usage 实测约 1.5 秒）。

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
