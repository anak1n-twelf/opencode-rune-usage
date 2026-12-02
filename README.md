<div align="center">

# OpenCode Rune Usage

**OpenCode Go allowance and Console budgets, inside OpenCode (Rune) — no second dashboard.**

*The built-in Usage plugin, published as a standalone Rune plugin.*

[![CI](https://github.com/anak1n-twelf/opencode-rune-usage/actions/workflows/ci.yml/badge.svg)](https://github.com/anak1n-twelf/opencode-rune-usage/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![OpenCode Rune](https://img.shields.io/badge/OpenCode%20Rune-1.13-6f42c1)](https://github.com/anomalyco/opencode-rune)
[![Luau](https://img.shields.io/badge/language-Luau%20%28strict%29-4b36b1)](#development)

[Features](#feature-tour) · [Install](#installation) · [Documentation](#documentation) · [Privacy](#privacy) · [Español](README.es.md)

</div>

<p align="center">
  <img src="docs/images/usage-dialog.png" alt="Usage dialog with OpenCode Go windows and Console budgets" width="640">
</p>

OpenCode Rune Usage is a standalone copy of the built-in [`plugins/usage`](https://github.com/anomalyco/opencode-rune/tree/dev/plugins/usage) `--!strict` Luau plugin from [OpenCode (Rune)](https://github.com/anomalyco/opencode-rune). It shows the OpenCode Go allowance and the Console budgets in a native dialog, with the same typography, tokens, icons and state machine as the app.

- **Native UI.** Built with `ui.*` nodes and host services. No DOM, CSS, JavaScript or second window.
- **Local first.** Limits come from the OpenCode server running on your machine. No proxy, no telemetry, no credentials.
- **Self-contained.** Ships its own English and Spanish catalogs, so it does not depend on the host's built-in messages.

> OpenCode (Rune) already ships this plugin built in. This repository publishes the source so you can study, vendor or modify it. Installing it standalone gives you a second **View usage** command; disable the built-in **Usage** plugin in **Settings → Extensions → Plugins** if you only want this copy.

## Feature tour

### One command, one dialog

| Where | Entry |
| --- | --- |
| Command palette | **View usage** — *See your OpenCode Go allowance and Console budgets* |
| Command id | `opencode-rune-usage.view` |

The dialog is a normal Rune dialog: host-drawn chrome, host typography and semantic colors. It follows the current theme and interface language.

### OpenCode Go windows

The **Usage** section shows the three Go windows — **rolling**, **weekly** and **monthly** — with the share used and the time until reset. A read that is still in progress keeps the cached numbers on screen; countdowns tick at the next minute boundary instead of waking the UI every frame. The same dialog follows the app theme:

<p align="center">
  <img src="docs/images/usage-dialog-light.png" alt="Usage dialog in the light theme" width="480">
</p>

### Console budgets

The **Console** section lists the workspace budgets ordered by what stops you first. Each row shows the label (all spend, vendors, price floor, picked models or each model), the spent amount, remaining budget, coverage, sharing scope and notes such as *runs out first*, *paused* or *includes web search*.

- A danger callout appears when paid models are paused or the workspace is out of credits.

![Out of credits callout](docs/images/usage-out-of-credits.png)
- When a budget is reached, **Other models still work** (or **Each model has its own …**) suggests a model with room and a **Switch model** button.
- The footer shows the next reset time and a **View details** link that opens the workspace usage page in your browser.

![Reached budget](docs/images/usage-budget-reached.png)

### Model badges

Paid models show the tightest applicable budget left next to their name in the model picker. A model whose budget is reached reads **Budget reached** and is marked critical. The badge follows the same model data the composer uses, so switching accounts or servers refreshes it.

### Explicit states

`loading`, `refreshing`, `ready`, `signed-out` and `failed` are one explicit state machine. Every read carries an attempt number and a 15-second timeout, so a late or stale answer never overwrites the current dialog. A failed read offers **Try again**; a signed-out server says so instead of showing an error.

### Localisation

Every user-facing string goes through the `I18n` service. The repo includes `locales/en.json` and `locales/es.json`; other languages fall back to the host's English messages.

![Signed-out state](docs/images/usage-signed-out.png)

## Installation

### Requirements

- **OpenCode (Rune)** with a plugin contract of 1.5 or newer (the manifest declares 1.5; the current app is 1.13).
- The **OpenCode server** must be connected. Go windows and Console budgets appear only when the server reports them.
- No Node.js, npm or build step: this repository is plain Luau.

### Windows (PowerShell)

```powershell
$dir = "$env:APPDATA\rune-opencode\plugins\opencode-rune-usage"
git clone --branch v0.1.0 https://github.com/anak1n-twelf/opencode-rune-usage.git "$dir"
```

### Linux

```bash
git clone --branch v0.1.0 https://github.com/anak1n-twelf/opencode-rune-usage.git \
  "$HOME/.local/share/rune-opencode/plugins/opencode-rune-usage"
```

### macOS

```bash
git clone --branch v0.1.0 https://github.com/anak1n-twelf/opencode-rune-usage.git \
  "$HOME/Library/Application Support/rune-opencode/plugins/opencode-rune-usage"
```

### Verify

1. Reopen Rune. When asked to enable **Usage**, choose **Enable** (the plugin id is `opencode-rune-usage`).
2. Open the command palette and run **View usage**.
3. If the command is missing, check [Troubleshooting](docs/troubleshooting.md).

To update, run `git pull` inside the clone. To uninstall, delete the folder and disable the plugin in Rune.

## Privacy and security

- **One local request.** The plugin reads `GET /api/experimental/usage/limits` from the connected OpenCode server when you open the dialog, when the model picker opens and after a successful session step.
- **No credentials in this repository.** No API keys, login tokens, account ids, session titles or personal paths. The plugin never reads Console tokens from disk.
- **One external link.** **View details** calls the host's `System:OpenExternal` with the workspace usage URL returned by the server. Nothing else leaves the app.

See [docs/privacy.md](docs/privacy.md) for the full data inventory.

## Compatibility

| | Status |
| --- | --- |
| OpenCode (Rune), contract 1.5+ | Supported |
| Windows, Linux, macOS | Same plugin folder on all three |
| Light and dark themes | Follows the app theme |
| English, Spanish | Included; other locales fall back to English |
| Official Electron OpenCode | Not supported — this is a Rune Luau plugin |

Rune's plugin API is additive. This copy declares the upstream contract (1.5) and uses only services available there, so newer hosts load it unchanged.

## How it works

```text
Rune dialog                     OpenCode server
┌──────────────────────────┐    ┌─────────────────────────────────┐
│ command "View usage"     │    │ /api/experimental/usage/limits  │
│ Go windows / budgets     │◀───│  { workspace, go, budgets }     │
│ model badges             │    └─────────────────────────────────┘
│ machine: loading → ready │
└──────────────────────────┘    Rune host services
                                I18n, Models, Server, Dialog, Theme
```

`init.luau` wires the command, dialog, cache and subscriptions. `machine.luau` is the explicit load state machine, `limits.luau` parses and ranks the server payload, and `view.luau` renders the native UI. See [docs/architecture.md](docs/architecture.md).

## Development

```bash
node scripts/check.mjs
```

`scripts/check.mjs` validates the manifest, the entry point and every `I18n:T` key against both catalogs. There are no automated UI tests: upstream Rune builds, runs and looks at the app. To iterate, point Rune at the folder with `--plugin-dir` and use the app's Luau hot reload.

Read [docs/development.md](docs/development.md) for the local workflow.

## Documentation

| Document | Contents |
| --- | --- |
| [Features](docs/features.md) | Every section, state and number in the dialog |
| [Installation](docs/installation.md) | Windows, Linux, macOS, update, uninstall |
| [Architecture](docs/architecture.md) | Files, data flow, state machine, badge algorithm |
| [Development](docs/development.md) | Checks, hot reload, localisation, release |
| [Privacy](docs/privacy.md) | Data inventory and network calls |
| [Troubleshooting](docs/troubleshooting.md) | Common problems and fixes |
| [Screenshots](docs/screenshots.md) | How the images were produced |
| [Contributing](CONTRIBUTING.md) | Issues, pull requests, style |
| [Security](SECURITY.md) | Reporting a vulnerability |
| [Changelog](CHANGELOG.md) | Release history |

## License

[MIT](LICENSE) © 2026 Anomaly — upstream plugin source.
Packaging, documentation and localisation extraction © 2026 Anak1n (TWELF Tech and Design).

OpenCode is a product of Anomaly Innovations. This is an independent community repository and is not affiliated with or endorsed by OpenCode. “OpenCode Go” refers to the subscription plan exposed by OpenCode's own local API.
