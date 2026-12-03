# 实时中文解说

## 插件作用

实时中文解说会通过服务端钩子监听当前 Paseo 守护进程上所有工作区的非后台、未归档 Agent（如 Claude、Codex/GPT、Antigravity/Gemini、DeepSeek 等），使用用户配置的 OpenAI 兼容 Chat Completions API，将最近的执行步骤实时翻译并总结为易懂的简体中文大白话。

服务端按守护进程范围跟踪活跃的非后台 Agent，而前端界面按当前打开的工作区展示对应 Agent 的解说结果：

- **输入框上方胶囊（Composer Pill）**：以简短一句话显示当前 Agent 正在做什么。
- **解说面板**：桌面端位于 Explorer 或 Workspace 侧边栏面板；移动端点击胶囊后以底部抽屉弹出展示。

## 工作原理

- 监听当前 Paseo 守护进程上所有工作区非后台 Agent 的回合、权限、归档与关闭生命周期事件（`agent.turn.before`、`agent.turn.after`、`agent.permission.before`、`agent.permission.after`、`agent.archive.after`、`agent.close.after`）。
- Agent 运行期间按设定间隔轮询时间线，并对提取出的摘要计算 SHA-1 指纹。内容成功总结后，若摘要指纹未变化则跳过重复请求；若请求失败，后续轮询可重试。
- 回合结束时自动生成完整结论；回合结束与手动刷新产生的总结会记入该 Agent 最多 5 条内存历史记录。
- 同一 Agent 的并发请求会自动排队合并，且回合结束与手动刷新优先于运行中的轮询更新。

## 配置要求

- 需要 Paseo `>= 0.16.0`。
- 需要一个 OpenAI 兼容的 Chat Completions API（用户自备 Base URL、API Key 与模型名）；当 Base URL 指向 `localhost`、`127.0.0.1` 或 `[::1]` 本机回环服务时，API Key 可留空。
- 内置 OpenCode Go、DeepSeek 官方、本机 oMLX / Ollama 快捷预设，并在插件设置页提供一键测试连接。

## 能力、设置、数据访问、权限与限制

### 能力与设置

- **核心能力**：实时胶囊、解说面板与移动端底部抽屉、权限与报错提醒、每个 Agent 最多 5 条内存历史总结（来自回合结束与手动刷新）、一键复制摘要、暂停/恢复追更，以及打开面板和打开设置的命令中心入口。
- **主要设置**：总开关、运行中实时追更与轮询间隔（4 / 6 / 10 / 15 秒）、回合结束自动总结、参考步数（5 / 8 / 12 / 16）、跳过以中文为主的对话（适用于自动总结，包括运行中追更与回合结束自动总结；当近期助手回复与思考文本以中文为主、无工具调用且无待确认权限时跳过；用户手动点击刷新时不受该开关限制）、关闭深度思考开关（接口不支持该参数时自动回退）以及附加解说风格提示词。

### 数据访问与网络

- 服务端钩子监听当前 Paseo 守护进程上所有工作区的非后台、未归档 Agent。即使客户端当前停留在其他工作区，只要插件已启用、配置有效且未暂停，运行中或回合结束的非后台 Agent 都会被总结并发送至所配置的接口。
- 插件会读取被跟踪 Agent 的状态、待确认权限信息以及最近时间线摘要；时间线摘要包含用户消息、助手回复片段、思考文本、工具调用参数与截断后的输出、待办、报错与通知。
- 发送至 `/chat/completions` 的请求体包含 `model`、`temperature`、`max_tokens` 与 `messages`，并在启用「关闭深度思考」且端点支持时可选附加 `thinking: { type: "disabled" }`。普通总结的 `messages` 中还包含：Agent 标题、Provider、当前状态、总结阶段（`live`、`turn_end` 或 `manual`）、待确认权限说明（存在时）、提取的时间线摘要，以及用户填写的自定义解说提示词（存在时）。
- 在插件设置页点击「测试连接」时，仅发送固定的连通性测试系统提示与 `"ping"` 测试消息（以及 `model`、`temperature`、`max_tokens` 和可选的 `thinking: { type: "disabled" }`），不包含任何 Agent 时间线数据。
- 除 Base URL 配置为本机回环地址（`localhost`、`127.0.0.1`、`[::1]`）外，这些数据会离开本机发送至对应的第三方模型服务商。
- 当配置的 Base URL 字符串包含 `opencode.ai`（不区分大小写）时，请求会附带 `x-opencode-session`（普通总结为 `paseo-live-zh-<agentId>`，连通性测试为 `paseo-live-zh-connection-test`）与 `x-opencode-client: paseo-live-zh` 请求头。
- API Key 存储在宿主插件设置中，仅作为 `Authorization: Bearer` 请求头发送至配置的端点；插件不记录 API Key，并在抛出或记录任何请求/响应异常消息前对已配置的 API Key 与 `Bearer` 凭证片段做脱敏处理。

### 权限与软件安装

- 不读写用户工作区中的任何文件。
- 不执行本地子进程。
- 不在运行时下载或安装任何外部软件。

### 限制

- 历史总结（来自回合结束与手动刷新）仅保存在插件进程内存中（每个 Agent 最多保留最近 5 条），插件重载或宿主重启后会清空。
- 不跟踪后台 Agent 和已归档 Agent。
- 可用性、响应延迟、速率限制与调用额度取决于用户所配置 API 端点的状态及账户配额。
