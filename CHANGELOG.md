# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## Unreleased

Nothing yet.

## 0.1.0 - 2026-12-02

### Added

- Standalone repository for the OpenCode (Rune) built-in **Usage** plugin, copied from
  [`anomalyco/opencode-rune/plugins/usage`](https://github.com/anomalyco/opencode-rune/tree/dev/plugins/usage)
  at upstream commit `f6182db0c6de93cb726168f9a3866972598868f3`.
- `locales/en.json` and `locales/es.json` with the `usage.*` and `command.usage.*` messages, so the
  plugin is self-contained outside the host's embedded catalogs.
- `scripts/check.mjs` and a CI workflow that validate the manifest, the entry point and i18n coverage.
- English and Spanish README, installation, features, architecture, development, privacy and
  troubleshooting guides, plus contributing, security and license files.

### Changed

- The manifest id is `opencode-rune-usage` instead of the built-in `usage`: Rune refuses a user plugin
  that shadows a built-in id. The command is therefore `opencode-rune-usage.view`.
- Version starts at `0.1.0` for this standalone release; the declared contract stays at the upstream
  `1.5`, which every newer Rune host accepts.

### Upstream behaviour (unchanged)

- OpenCode Go rolling, weekly and monthly windows with reset countdowns.
- Console budgets ranked by what stops you first, with callouts, notes and a model-switch action.
- Tightest-budget badges on paid models in the model picker.
- Explicit `loading`, `refreshing`, `ready`, `signed-out` and `failed` load states with a 15-second
  timeout and attempt-numbered responses.
