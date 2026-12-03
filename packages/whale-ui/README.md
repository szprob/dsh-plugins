# dsh-whale-ui · 鲸鱼娘界面

把 DeepSeek Harness Web 界面里几个显眼的 DSH 元素换成会动的鲸鱼娘：

| 位置 | 效果 |
|---|---|
| 左上角侧栏品牌 / 新会话 | 鲸鱼娘 ＋ 可点击的「New Chat」气泡（点它新建会话并自动聚焦输入框，可直接打字） |
| 新会话首页 | 去掉「探索未至之境」大字，改为**四只不同动作的鲸鱼娘**横排，每只头顶一个气泡（写周报 / 解释代码 / 总结目录 / 同步代码）；点鲸鱼娘或气泡都填入对应 prompt，仅首页显示 |
| 右下角发送 / 停止按钮 | 鲸鱼娘；空闲待机，生成中变成「认真工作」动作；头顶有**英文状态气泡**（Working on it… / Searching… 等）；拖文件到输入框时播放「吃东西」动画 |
| 左下角账号区 | 头像右侧的鲸鱼娘热区点击打开**控制面板**（当前会话信息 / 在 Finder 打开 / 回到顶部 / 回到底部 / 复制最后回复 / 「当前聊天自动移到顶部」开关：发送消息、会话开始运行时，该会话自动升到列表顶部（仅打开会话不会移动））；左侧仍走原生账号菜单进设置 |
| 会话列表「正在运行」状态点 | 转圈动画换成鲸鱼图标 |
| 会话列表行悬浮条 | 鲸鱼娘「**移到顶部**」按钮：把该会话移到所在分组的最前面，但**不置顶**（不出现置顶标记，也不固定在顶部）；原生置顶悬浮按钮已隐藏，置顶改由每行的「…」菜单提供 |

四处用的是**不同的透明 WebM 序列帧动画**（浏览器原生解码，角色本身在动，不是整张图平移）。所有素材内联在 `client.js` 里，所以该文件较大（约 3 MB）；不依赖外部网络资源。发送、停止、新建会话仍是 DSH 原来的功能，本插件只做外观替换，不替换按钮本体。

## 安装

加入本仓库的索引源后，在插件市场搜「鲸鱼娘」安装；或：

```sh
dsh plugin --profile desktop add "github:szprob/dsh-plugins#path:/packages/whale-ui"
```

装完重启 DSH 并刷新页面（Cmd/Ctrl + Shift + R 强刷清缓存）。

## 配置

无须配置。遵循 `prefers-reduced-motion`：系统开启「减少动态效果」时，品牌位的动画会停止。

## 实现说明

界面里几个位置靠 `[class*="_xxx"]` 这类 hash 类名片段定位（宿主用 CSS Modules，类名带构建哈希）。**改样式前先确认选择器真的命中**：

- 会话列表的运行状态点由 `@deepseek-ai/dsh-client-ui-primitives` 的 `StateDot` 渲染，`state === 'ongoing'` 时输出 `<svg data-state="ongoing">`。这个包**不在** `dsh-client-ui-*/lib/client.js` 里，而是内联进 `dsh-web-frontend/dist/assets/` 的前端 bundle —— 按 ui 包名搜索会误判成「选择器不存在」。
- 「移到顶部」写的是**浏览器本地的排序 store**（`uiWorkspace.view.setOrderBy` + `pinSessionOrder`），和拖拽排序同一套动作，所以不碰 Host 的置顶集合。它的 seed 必须取**当前渲染出来的行顺序**（`[data-row-key^="session:"]`）：用 Workspace 成员列表做 seed 会把已归档会话带回 reconcile，顺序与 DOM 对不上，看起来就像「点了没反应」。
- 隐藏原生置顶按钮靠 `button[aria-label="置顶会话"]` / `取消置顶`。宿主换了措辞（其他语言界面）时需要同步补上对应文案。
- 悬停提示**不要用原生 `title`**：Electron 里它要么不弹、要么很晚才弹，React 重渲染还会把气泡吞掉（实测悬停 1.5s 无任何文字）。按钮改带 `data-tip`，由 `.dwhale-top-btn::after` 画气泡，`right` 锚定在按钮右边缘——居中会溢出侧栏右边界被裁掉。
- `tests/smoke.mjs` 已对这几条关键规则加断言，误删会直接让测试失败。

## 素材署名

插件代码：MIT。

鲸鱼娘立绘与透明动画来自以下社区开源项目，均为**非商用**素材，引用时保留原署名：

- 立绘原图：[fornarwhal/deepseek-whale-girl-icon](https://github.com/fornarwhal/deepseek-whale-girl-icon)，CC BY-NC-SA 4.0
  - 角色形象：上善无形（原创 OC「溟月」）
  - DeepSeek 元素二创：ZipZipPipe
  - 去伪影修复：QYQCAMIAO
- 透明动画序列：[yanzwzz/dsh-whale-girl-pet](https://github.com/yanzwzz/dsh-whale-girl-pet)，MIT（代码）/ 素材见其仓库说明

本插件仅作个人非商业用途，保留上述署名与许可声明。
