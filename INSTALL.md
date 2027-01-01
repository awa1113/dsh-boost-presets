# DSH 插件安装 / Install

在 DSH「插件 → 添加插件」中分别粘贴所需插件的完整地址。安装后新建会话选择预设。

Paste one complete URL at a time in **Plugins → Add plugin**. Open a new session to select the preset.

## dsh-standard-boost · 0.2.0

```text
git+https://github.com/awa1113/dsh-boost-presets.git#a6dd41f618d2f2e1d2cfcf8f8ce8386c678c3c82&path:/packages/standard-boost
```

## dsh-astra-lite · 0.2.0

```text
git+https://github.com/awa1113/dsh-boost-presets.git#a6dd41f618d2f2e1d2cfcf8f8ce8386c678c3c82&path:/packages/astra-lite
```

## 更新与移除 / Updates and removal

启用「自定义插件索引」后，在「发现」的索引源设置中添加下方地址。刷新索引后，出现新版本时可更新。在已安装插件列表中可分别禁用或移除。

With **Custom plugin indexes** enabled, add this index in **Discover** and refresh for new versions. Disable or remove either bundle independently in Plugins.

```text
git+https://github.com/awa1113/dsh-boost-presets.git
```
