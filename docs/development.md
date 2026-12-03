# Development

```bash
node scripts/check.mjs
```

The script checks `plugin.toml`, `init.js`, `init.luau`, `icons/usage.svg`, and that every `f.t("…")` key in the JavaScript and Luau sources exists in both locale files. Plural keys may be stored as `<key>.one` and `<key>.other`.

Rune does not ship automated UI tests for plugins. Run the app and look at **Settings → Usage**, the session header and the side panel.

Use one load path. Either the profile junction under the Rune plugins directory, or `--plugin-dir` for an isolated check. Not both: the plugin would load twice.

Make every change in the `.js` module first, then mirror it into the `.luau` twin when it also applies to older builds.

The manifest contract is `1.13`. Newer hosts still load it. Slots that official Rune does not provide (`sidebar.footer`, the titlebar icon variant) are probed at runtime and skipped.
