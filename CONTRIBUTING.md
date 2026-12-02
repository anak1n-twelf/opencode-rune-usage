# Contributing

Thanks for taking the time to improve OpenCode Rune Usage.

## Before you start

- Read [docs/architecture.md](docs/architecture.md) and [docs/development.md](docs/development.md).
- Search existing issues and pull requests.
- Changes to the four Luau sources should follow upstream `anomalyco/opencode-rune`: fix the host
  first, then update this standalone copy and say which upstream commit it matches.
- Never include real API keys, account IDs, prompts, session titles or personal file paths in an
  issue, pull request, fixture or screenshot.

## Development setup

```bash
git clone https://github.com/anak1n-twelf/opencode-rune-usage.git
cd opencode-rune-usage
node scripts/check.mjs
```

Copy or symlink the folder into your Rune user plugin directory and reload Rune. See
[docs/installation.md](docs/installation.md).

## What to include in a pull request

- A short description of the problem and the solution.
- The user-visible behavior change, with a screenshot or a short recording for UI work.
- A reference to the upstream change when the fix belongs in `opencode-rune`.
- Updated copy in **both** `locales/en.json` and `locales/es.json`.
- Documentation updates when a section, state or data source changes.
- A clean `node scripts/check.mjs`.

## Style

- `--!strict` Luau. No DOM, CSS, JS or Solid/React patterns.
- Build `ui.*` nodes only inside a real render; use `view:Memo` with `changed:Version()` in the key.
- `require("@self/mod")` from `init.luau` and `require("./mod")` from other modules.
- Official icon names and semantic color tokens; no bundled fonts, icons or local copies of assets.
- All user-facing strings go through `I18n:T` with `{{placeholder}}` keys, present in both catalogs.
- Comments explain why, not what.

## Commit messages

Short imperative subjects. One logical change per commit.

```text
Add the weekly reset countdown
Port upstream badges refresh fix
Document the Spanish catalog fallback
```

## Testing UI changes

There are no automated UI tests, upstream or here. Verify by running Rune with the plugin enabled:

1. Open **View usage** with a signed-in Console account: budgets, notes and reset footer.
2. Open it with only OpenCode Go: the Go windows and the empty Console state.
3. Go offline or sign out: the signed-out and failed states, then **Try again**.
4. Open the model picker with paid models: badges and the reached-budget label.
5. Check light and dark themes and a narrow window.
6. Check English and Spanish.

## Reporting security issues

Do not open a public issue. Follow [SECURITY.md](SECURITY.md).

## License

By contributing, you agree that your contribution is licensed under the MIT license.
