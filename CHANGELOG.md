# 更新日志（Changelog）

## 2026-12-02 — 移动端适配与会话串台修复

### 移动端适配（iOS / Android）
- **原地底部抽屉展示中文解说**：在 Paseo 手机 App（`Platform.OS !== "web"`）点击输入框上方状态胶囊（Composer Pill）时，改为调用宿主原生 `popover` Bottom Sheet 原地展开**当前会话**的完整中文解说，不再调用 `openPanel` 强行跳转 Explorer，彻底避免关闭当前子对话 Sheet、跳回很久之前底层对话以及返回路径被破坏的问题。
- **手机端滚动与触控优化**：在 `layout.compact` 下的 Bottom Sheet 严格不嵌套内层 `ScrollView`（避免宿主抽屉高度测量塌缩）；优化手机端按钮触控热区、窄屏顶部栏排版与深浅色主题卡片对比层级；工作区面板的多 Agent 切换条在窄屏下改为横向滚动。
- **抽离共用解说视图**：新增 `client/summary-view.tsx` 与 `client/pill-sheet.tsx`，统一手机端 Bottom Sheet 与桌面端侧边栏面板的摘要展示、步骤时间线、一键复制、暂停/恢复追更、刷新及设置入口。

### 会话定位与稳定性修复
- **解除单页 100 条分页截断**：客户端目录监听（`client/pills.tsx`）与服务端同步（`server/service.ts`）均改为沿 `pageInfo.hasMore && pageInfo.nextCursor` 循环翻页拉全（上限 20 页，带防死循环与竞态保护），修复未归档会话超过 100 条时漏注册胶囊、漏同步或被误清理的问题；客户端续页失败时保留既有胶囊并自动安排重试。
- **新增单 Agent 实时订阅与按需同步**：`shared/contracts.ts` 新增 `live_zh.watch_agent`（`watchAgentSummarySub`）单会话订阅契约（保持既有 RPC/订阅兼容）；服务端新增 `ensureAgentSynced`、`watchAgentSummarySub` 推送与 `workspaceId === null` 单会话广播，手机端弹窗始终只绑定并实时追更当前精确 `agentId`。
- **修复工作区面板跨会话串台**：`client/panel.tsx` 切换 `workspaceId` 时彻底隔离并重置旧工作区缓存与选中态，`focusPanelAgent` 改为按 `workspaceId` 隔离；目标会话暂未出现在列表时不再静默回退展示或刷新其他旧对话，提供明确的加载/缺失/报错提示与重试或主动切换入口。
- **修复翻页误清理与归档会话复活**：服务端引入 `localTouchedAt` 时间戳避免翻页期间新启动的会话被误清理；统一过滤 `archivedAt` 与 `background` 会话，移除 `refreshAgent` 伪造 `workspaceId: null` 占位缓存的逻辑，防止已归档或已删除会话污染活跃工作区缓存。

## 2026-11-20 — 初始版本

- 发布 `paseo-live-zh` 初始版本，支持输入框上方实时状态胶囊、右侧独立中文解说面板、OpenAI 兼容 API 快捷预设与实时追更机制。
