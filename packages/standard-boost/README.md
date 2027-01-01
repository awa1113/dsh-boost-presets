# Standard Boost

新建会话时选择 **Standard Boost**（`standard-boost`）。它与原版 Standard 并列，适合先排查、再决定是否动手的任务。

### 如何授权

把前缀放在消息开头，后面写明本轮要做的事。按需选择最小权限：

| 示例消息 | 这一轮可以做什么 |
| --- | --- |
| 看看启动失败的原因，给出修复建议。 | 只读调查，不修改文件、不运行 Shell。 |
| 执行：只在启动脚本中修正配置路径。 | 编辑项目文件，不运行 Shell。 |
| 完全执行：运行启动脚本的单元测试，报告结果。 | 开放包括 Shell 在内的执行通道。 |

也可用 `执行: 任务` 或 `!do 任务` 编辑，用 `!run 任务` 完整执行。授权不延续到下一轮；只回复“继续”不会再次开放写入。计划模式和子代理保持只读。

即使直接要求「修复」，没有前缀也只调查。编辑档仅支持 `edit` / `write` 和本地工作目录相对路径，不支持 `apply_patch`、绝对路径、链接或 `.git` 目录。完全执行档解除本预设对所有工具的限制，包括插件管理。授权后本轮若再收到用户消息，收回授权。退出计划后请另发一条带前缀的任务。

**这不是系统沙箱。** 前缀控制本轮可调用的工具，不保证命令只影响消息中提到的对象。Shell 和第三方工具可能产生额外副作用。需要严格隔离时，请使用 DSH 的只读权限或独立环境。预设不会提升宿主权限。

### 工具显示与验收

调查、编辑和计划阶段按会话精简继承的工具定义和操作说明，完整执行不裁剪。宿主直接注册到 Agent 的工具仍可能可见；最终以执行守卫为准。受限档 `plugin_manager` 只允许 `list_plugins`、`list_bundles`、`list_version_exemptions`，仍须满足宿主审批。可以联网搜索（取决于提供方），但抓取网页、声明文件交付和发起委派需要完整档。无写入授权时报告直接给正文。

预设引导模型先核对证据、保护已有修改、确认失败后的副作用，按最终可见结果报告已验证和未验证项。这些是行为指导，不是对模型判断的保证。上下文压缩沿用宿主摘要，不据此恢复写权限。

## English

Select **Standard Boost** (`standard-boost`) in a new session. It sits alongside the original Standard preset. Start in read-only mode and grant extra access only when needed.

| Example message | Access for this turn |
| --- | --- |
| Find the cause of the startup failure and suggest a fix. | Inspect without editing files or running a shell. |
| `!do Fix only the configuration path in the startup script.` | Edit project files without a shell. |
| `!run Run the startup unit tests and report the results.` | Use execution tools, including the shell. |

Put the prefix at the start of your message, followed by the specific task. Access expires after one turn. A plain “continue” does not renew it. Plan mode and subagents remain read-only.

Without a prefix even a direct request to fix code stays read-only. Edit mode allows only `edit` and `write` with local workspace-relative paths, excluding links and `.git`; no `apply_patch`. Full mode lifts this preset's guard on all tools including plugin management. Additional user messages in the same turn revoke access. After planning, start a fresh turn with a prefix.

Restricted turns narrow inherited tool definitions and guidance; full turns retain them. Agent-owned tools may still appear. The guard checks calls independently, allowing only `list_plugins`, `list_bundles` and `list_version_exemptions` on `plugin_manager` in restricted modes, subject to host approval. Web search may be available; fetching pages, presenting files and starting delegation need full access. Reports can be delivered inline.

The prompt asks for direct evidence, minimal changes, checking partial effects before retrying and verification of user-visible outcomes. These are guidelines, not programmatic guarantees. Compaction uses the host summary without restoring grants.

**This is not a system sandbox.** The prefix controls tool access, not the precise effects of a command. Shell commands and third-party tools may have additional side effects. For strict isolation, use read-only host permissions or a separate environment. The preset does not elevate host permissions.
