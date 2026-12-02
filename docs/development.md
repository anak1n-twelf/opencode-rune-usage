# Development

## Checks

```bash
node scripts/check.mjs
```

The script checks that `plugin.toml` still declares an id, name, version, contract and description,
that `init.luau` exists, and that every `I18n:T("…")` key in the Luau sources is present in both
`locales/en.json` and `locales/es.json`. It also knows the keys selected dynamically in
`view.luau`. CI runs it on every push and pull request to `main`.

There are no automated UI tests. Upstream Rune's policy is "application code is truth": build,
run and look at the app.

## Local loop

1. Copy or symlink this folder into your Rune user plugin directory, or launch Rune with
   `--plugin-dir <this folder>`. Do not use both paths at once.
2. Start a development build with Luau hot reload (`pwsh scripts/dev-fast.ps1` or
   `scripts/dev-fast.sh` in `opencode-rune`).
3. Run **View usage** in the palette. Edits to `.luau` files reload in place.
4. Use Rune's `--fixture`/story tooling to inspect preview states without a live server:
   the dialog accepts preview data with `load = "ready" | "loading" | "signed-out" | "failed"`,
   plus `model` and `credits`. [docs/screenshots.md](screenshots.md) explains how the images in
   `docs/images/` were captured from those story variants.

## Editing rules

- `--!strict` Luau; `require("@self/mod")` from `init.luau`, `require("./mod")` elsewhere.
- Read host state inside `render` so dependencies register; never rely on a stale copy alone.
- Do not yield inside `render`; use `view:Handler` and `task.spawn` for async work.
- Add every new string to **both** locale files.
- Keep the four-file split: wiring, state machine, data model, view.

## Keeping in sync with upstream

The sources come from `anomalyco/opencode-rune/plugins/usage`. To sync, compare that folder with
this one and keep the manifest's distinct id (`opencode-rune-usage`) and version. Record the upstream
commit in `CHANGELOG.md` when you port a change, and prefer landing the fix in `opencode-rune` first.

## Release

1. Run `node scripts/check.mjs`.
2. Bump `version` in `plugin.toml` and add a `CHANGELOG.md` entry.
3. Update the `--branch v…` commands in both READMEs and `docs/installation.md`.
4. Tag `vX.Y.Z` and publish the release with the tag; the clone commands pin that tag.
