# Offline DSH regression and context measurements

Use a **dedicated Node process** from the repository root. Tested on Windows, Node 26.15.1 and the unpacked DSH 0.4.0-rc.1 layout. `DSH_INSTALL_DIR` must identify the installed `@deepseek-ai/dsh` CLI directory, not a profile. Unit tests require the repository's existing `yaml` dev dependency.

```powershell
node --test --test-isolation=none tests/*.test.js
node integration/offline.mjs                   # or append astra-lite / standard-boost
node integration/context-metrics.mjs --sections --tools --desktop=integration/desktop-tools.example.json
foreach ($n in 160,120,100) { node integration/context-metrics.mjs "--limit=$n" }
```

Optional: only pass a **trusted local** `dsh-grill-deck` package. This imports its JS into the disposable test host, not the desktop profile. The real card handler runs with an in-memory `user-questions/request` answerer, not a real UI. No plugin is installed. Omit `--grill` to test Office instead.

```powershell
$deck = Join-Path $env:DSH_PROFILE_DIR 'node_modules/dsh-grill-deck'
node integration/context-metrics.mjs "--grill=$deck" --static-grill
foreach ($n in 160,120,100) { node integration/context-metrics.mjs "--grill=$deck" "--limit=$n" }
```

Optional foreground smoke test: set `OFFLINE_TEST_SHELL=1` in the test process for `node integration/offline.mjs astra-lite`. This dispatches only `echo astra-ok` to the SDK shell. A nested Windows sandbox may reject setup; without this option the suite checks the shell declaration, absence of the background parameter, and guards only. Do not count that as an actual command run.

`integration/sdk.mjs` uses real DSH boot, preset composition, registry, Agent lifecycle, skills, prompt assembly, plan state and tool guards. It creates a disposable home, resolves packages through process-local Node module hooks and pins manifest copies there for compatibility checks. No junctions, duplicate host runtime, dependency installation or profile changes. It changes process environment and blocks fetch, disables startup, server, telemetry and HMR, and never starts a model call. Management services are placeholders. The SDK tests assert ACTIVE and an unbroken new-session roster; they are not desktop menu, installation or model tests.

The tests synthesize turn, claim and admission events. `offline.mjs` checks both permitted and rejected temp file calls, Office, multiple scopes, actual rendered guidance and plan transitions. `context-metrics.mjs` measures `ToolStep` + `assemble()` and first pre-step messages. The activation and resume samples are new assemblies only; `null` means no message stage. Resume uses a synthetic Native request header and real session persistence. `--desktop` accepts a JSON array of **names only** from `Tool.listTools`; the example is a non-cold snapshot, not an expectation. Do not save prompts, file contents, credentials or full requests. See [results and limits](../docs/PRESET-BENCHMARK.md).
