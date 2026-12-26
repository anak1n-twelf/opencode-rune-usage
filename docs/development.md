# Development

```bash
node dev/verify.mjs
node scripts/check.mjs
pnpm test
```

`dev/verify.mjs` checks the package export, the manifest contract, JavaScript syntax and locale key parity. `scripts/check.mjs` checks i18n coverage, and `pnpm test` runs the unit tests with `node --test`.

`scripts/check.mjs` checks `plugin.toml`, `init.js`, `icons/usage.svg`, and that every `f.t("…")` key in the JavaScript sources exists in both locale files. Plural keys may be stored as `<key>.one` and `<key>.other`.

`node --test test/*.test.js` runs the plugin's tests against a stand-in host: report and panel redraws, session statistics, Console key storage, session-file scans and Codex's launch. The file-scan and Codex tests need Windows and PowerShell. Also run the app and look at **Settings → Usage**, the session header and the side panel.

Use one load path. Either the profile junction under the OpenCode Desktop plugins directory, or `--plugin-dir` for an isolated check. Not both: the plugin would load twice.

Make every change in the `.js` module. There is no `.luau` twin.

The manifest contract is `1.22`. Contributions a host refuses are caught at startup and skipped.

`plugin.toml` declares `capabilities = ["network", "process", "secrets"]`: `network` for the Console export over HTTPS, `secrets` for the Console key, and `process` for Claude Code, Codex CLI, the PowerShell child that adds up their session files and the one that unlocks a key saved before 0.8.0. The host default-denies undeclared privileged capabilities.
