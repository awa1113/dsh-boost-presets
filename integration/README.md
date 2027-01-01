# Offline DSH smoke test

Run this file in a **dedicated Node.js process**, from the repository root. The test expects the unpacked desktop layout of DSH 0.4.0-rc.1 and a current Node.js (tested with Node 26). `DSH_INSTALL_DIR` must point to the `@deepseek-ai/dsh` CLI package directory, not the profile. DSH normally sets it for shell tools.

```sh
node integration/offline.mjs
# Or check one preset and the upstream baseline:
node integration/offline.mjs astra-lite
node integration/offline.mjs standard-boost
```

The script uses the installation's real `dsh-app-boot`, SDK preset host, preset registry, agent factory, skill service, prompt assembler, plan state and tool guards. It creates a disposable test directory with local package links; it never installs a bundle. The test process redirects home and workspace paths there, disables the SDK server, telemetry and HMR, and does not start a model turn. `profileContext` and `pluginManager` are placeholders for registering the management tool, **not** a test of real installation or removal.

The test checks the stock Standard default, skill visibility, Astra's minimal prompt and plan-mode write denial, and Boost's session-based authorization transitions. Session messages for Boost are published synthetically. Only a forbidden `write` into the temporary directory reaches tool dispatch; shell access is checked with the registered guards, never by launching a shell. Counts describe this SDK composition only: the desktop's third-party plugins, dynamic schemas and model tokenizer can change actual costs.
