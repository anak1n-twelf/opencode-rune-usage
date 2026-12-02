# Troubleshooting

## The **View usage** command is missing

- Confirm the folder is in the user plugin directory and contains `plugin.toml` and `init.luau`.
- Reopen Rune. Enable **Usage** when it asks; check **Settings → Extensions → Plugins** and confirm
  the id `opencode-rune-usage` is enabled.
- The palette entry only exists while a composer session is active.
- If you see two **View usage** commands, that is the built-in plugin plus this copy. Disable the
  built-in one.

## Rune says "A built-in plugin already has this id"

That means `plugin.toml` was changed back to `id = "usage"`. Rune refuses a user plugin that
shadows a built-in id. Keep `id = "opencode-rune-usage"`.

## The dialog says the user is signed out

The server returned `null` or `{"data": null}`. Sign in to OpenCode on the machine that runs the
OpenCode server, then reopen the dialog.

## The dialog says it couldn't load usage

- Check that the OpenCode server is connected and healthy.
- Run **Try again**. A read that takes more than 15 seconds is dropped automatically.
- Confirm the server exposes `/api/experimental/usage/limits`; older servers do not.

## Go windows are empty

Go windows are reported only for an OpenCode Go subscription. Console budgets and the rest of the
dialog work without it.

## Budget rows are empty

Budgets come from the connected workspace's Console account. If none are configured, the Console
section shows its empty state. Only workspace admins can change budgets; the plugin only reads them.

## Model badges do not appear

Badges are computed for paid models. They refresh on model-list, picker, session and server changes,
and after a successful session step for the routed session. Switching accounts clears the cache.

## The text is untranslated or shows raw keys

Run `node scripts/check.mjs`. Every `I18n:T` key must exist in `locales/en.json` and
`locales/es.json`. Languages other than English and Spanish fall back to the host's English
messages.

## The dialog looks wrong in a narrow window

The dialog follows the host's normal-size preset and semantic tokens. Do not add custom widths or
colors; fix the layout with native boxes and let labels truncate. Compare with the built-in
`plugins/usage` dialog in `opencode-rune` before changing anything.
