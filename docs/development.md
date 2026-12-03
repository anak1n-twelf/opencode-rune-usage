# Development

```bash
node scripts/check.mjs
```

The script checks `plugin.toml`, `icons/usage.svg`, and that every `f.t("…")` key in the Luau sources exists in both locale files. Plural keys may be stored as `<key>.one` and `<key>.other`.

Rune does not ship automated UI tests for plugins. Run the app and look at **Settings → Usage**, the session header and the side panel.

Use one load path. Either the profile junction under the Rune plugins directory, or `--plugin-dir` for an isolated check. Not both: the plugin would load twice.

The manifest contract is `1.13`. Newer hosts still load it. Fork-only slots (`sidebar.footer`, titlebar icon variant) are probed at runtime and skipped on the official app.
