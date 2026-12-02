# dsh-ask-inline

Keep the chat input usable while the agent asks questions. See `docs/DETAIL.md`.

Install into a DSH profile with Plugins → Add plugin → this directory, or `plugin_manager install_bundle` with this absolute path.

## Notes

- 计划审批（plan review）不接管：官方有专门的审批面板，能渲染 plan markdown 并只允许 approve/decline。本插件只在 `conversation.composer` 链上处理普通提问。
- 推荐选项识别三种写法：`(Recommended)`、`(推荐)`、`（推荐）`，与官方 `parseRecommendedLabel` 一致。

## Development

```sh
node tests/select.mjs   # 选择器与推荐标签回归测试
```
