# Astra Lite

新建会话时选择 **Astra Lite**（`astra-lite`），再选择你想用的模型。这个预设只添加简短的插件使用指引，不要求固定的开发流程。

### 直接描述任务

- 不确定有哪些入口？先问：“当前会话可以用哪些插件处理文档？”
- 已启用相应能力？试试：“请用图片生成插件画一张横版的海边日落插画。”

**轻量不等于只读。** 预设保留技能发现、文件读写和前台 Shell，仍遵循宿主权限与项目指令。需要先看方案时，可使用 `/plan`。如需子代理、后台任务或长期目标，可新建会话选择 Standard。

可用能力取决于 DSH 和已启用的插件。预设不附带第三方图片生成插件，也不会自动为你开通外部服务。

### 按需显示访谈工具

如果已启用 Grill Deck，且新建本地会话能发现 `grilling`，常规工具目录暂不包含 `grill_round`。先加载 `grilling`（或使用 `/grilling`）；成功后下一次工具快照才会显示原工具。计划模式仍禁止出卡。已启用访谈、已声明过工具的恢复会话或无法确认发现入口时，保留原工具。未安装插件时不会自动安装。开发者可将预设配置 `deferGrill` 设为 `false` 恢复静态目录。

## English

Select **Astra Lite** (`astra-lite`) in a new session and choose your model. This preset adds short instructions for using plugins without imposing a coding workflow.

### Describe the task directly

- To discover capabilities, ask: “Which plugins can work with documents in this session?”
- If image generation is enabled, try: “Use the image plugin to illustrate a seaside sunset in landscape format.”

**Lightweight does not mean read-only.** The preset keeps skill discovery, file editing and a foreground shell. Host permissions and project instructions still apply. Use `/plan` to ask for a plan first. For subagents, background jobs or persistent goals, start a new session with Standard.

When Grill Deck exposes a discoverable `grilling` skill in a fresh local session, `grill_round` is deferred until the next tool snapshot after successful skill activation. Load `grilling` first or use `/grilling`. Planning still blocks the card. Armed interviews, resumed sessions with a prior tool declaration, and uncertain discovery keep static availability. Set `deferGrill: false` in the preset patch to opt out.

Available capabilities depend on DSH and your enabled plugins. This preset does not bundle third-party image tools or activate external services.
