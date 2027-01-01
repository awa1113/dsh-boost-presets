# DSH Boost Presets

两个独立的 DeepSeek Harness 社区插件。使用 DSH 官方 Bundle 机制，**不覆盖 Standard，不绑定模型，不改宿主权限**。无需安装 Pi 或 Purge。针对 DSH `0.4.0-rc.1` 开发。

**[安装地址、更新与移除 →](INSTALL.md)**　·　[Standard Boost 使用说明](packages/standard-boost/README.md)　·　[Astra Lite 使用说明](packages/astra-lite/README.md)

| 新会话预设 | 适合 | 主要行为 |
| --- | --- | --- |
| Standard Boost | DeepSeek Flash 等，先诊断再动手 | 默认只读工具白名单，单轮显式授权；保留开发、计划、技能与上下文压缩 |
| Astra Lite | GPT 等，优先使用 DSH 插件 | 极短插件入口提示，保留技能、Office、文件读写和前台 Shell；**默认可写** |

## Standard Boost：先查后改

```text
看看为什么启动失败。                         → 调查，不执行 Shell 或写文件
执行：只修改 src/config.ts 的默认路径。      → 本地项目相对路径 edit/write
完全执行：运行单元测试，不安装依赖。          → 开放全部工具，任务仍以用户限定为准
继续分析日志。                               → 回到调查
```

这是**按工具分档**，不是自然语言权限推断。`!do task` 和 `!run task` 是两个执行档的英文简写。前缀须放在会话所有者消息的首个文本块开头，不要先贴附件。无前缀的「修复」仍是调查。计划模式、子代理、恢复后缺少当前轮记录时一律按只读处理。授权不跨轮，自动续轮也不继承。

- 调查允许文件读取、搜索、技能、提问、会话内进度、部分只读查询和联网搜索；不代表完全离线。未知插件、桌面操作、Shell、通用补丁和委派默认被拒。需要只读委派时，主代理仍要先取得完整执行档，子代理自身没有执行授权。
- 编辑档拒绝绝对路径、父目录、链接和 `.git` 目录。完整档不再拦截任何插件工具，包括 Shell、管理和外部操作。`/plan` 使用宿主计划状态，批准后另发新任务授权执行。
- 拦截发生在 DSH 工具执行管线，不限制用户自己在界面进行的操作，也不能隔离非受管插件、并发文件系统变化或约束任意命令的具体效果。请保留宿主沙箱。工具定义仍可能显示，**可见不等于获准执行**。

## Astra Lite：插件优先

普通模式仅贡献一段插件入口指引，不要求 Todo、进度播报、代理分工或固定回复格式。技能摘要按需加载正文；不接管宿主动态注册的工具，也不另建分页协议。实际工具、插件依赖及项目指令取决于宿主。`/plan` 时启用只读工具白名单。

## 插件已启用，但新会话里找不到模式？

在 **设置 → Agent 预设** 查看对应卡片。DSH 会从新会话菜单中隐藏加载失败的预设。若显示 `standard-boost-policy (dsh-standard-boost): never started`，在插件管理器中仅关闭 **Standard Boost**，等操作完成后再启用，让 DSH 重新挂载整个预设。回到设置确认「加载失败」消失，再打开新会话选择模式。无需关闭权限保护或修改原版 Standard。

发布验收不能只检查安装成功或注册记录：还要验证桌面端 `agentPresets.remoteExportList()` 对应项没有 `broken`，且 `compositionInventory()` 中策略组件已激活。离线 SDK 测试不能代替桌面端热加载验证。

## 开发、发布与回滚

```sh
npm ci --ignore-scripts
npm test
# 需要设置 DSH_INSTALL_DIR，详见 integration/README.md
npm run integration
npm run metrics
```

v0.2.0：[离线基准及验收状态](docs/PRESET-BENCHMARK.md) · [模型回归用例](docs/BEHAVIOR-TESTS.md)。Boost 按轮精简继承工具；Astra 对可发现的 Grill 访谈工具试行按需显示。

两个包均无运行时 npm 依赖和安装脚本。离线集成使用真实 DSH SDK 和模拟用户消息，不请求模型，不代表实际模型准确率或桌面插件数量。见 [集成测试说明](integration/README.md)。

1. 仅提高有变更的包的版本，完成测试，提交 `packages/` 中的源码。
2. 在 DSH 环境运行 `node scripts/release-index.mjs`，再单独提交 `index.json` 和 `INSTALL.md`。脚本使用官方索引解析器校验并保留旧版本。推送两个提交；不要改写已发布历史。
3. 通过 DSH 的自定义索引刷新更新。Git 安装固定完整提交及子目录，不跟踪分支。要回滚，在插件管理器中移除相应包后，使用旧版本的固定地址重新安装。已有会话可能保留旧预设，验证请新建会话。

## English

Two independently installable community presets for DeepSeek Harness. **Standard Boost** defaults to investigation; `!do task` permits local relative file edits, `!run task` permits all host tools for one turn. **Astra Lite** is a small, writable plugin workspace. Neither replaces Standard or changes the selected model. See [installation and updates](INSTALL.md) and the bilingual guides above. These policies are not an OS sandbox.
