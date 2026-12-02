# Installation

The plugin is a folder of Luau files. Rune loads it from its user plugin directory; there is no
build step and no npm.

## Requirements

- **OpenCode (Rune)**, with a plugin contract of 1.5 or newer. The manifest declares 1.5; the
  current app is 1.13, so every current build loads it.
- A connected **OpenCode server**. Without it the dialog shows the signed-out state.
- An **OpenCode Go** subscription for the Go windows and a **Console** account for budgets. The
  plugin renders the empty states without either.

## User plugin directory

| OS | Path |
| --- | --- |
| Windows | `%APPDATA%\rune-opencode\plugins\opencode-rune-usage\` |
| Linux | `~/.local/share/rune-opencode/plugins/opencode-rune-usage/` |
| macOS | `~/Library/Application Support/rune-opencode/plugins/opencode-rune-usage/` |

The folder name is not part of the contract, but keeping it equal to the plugin id makes updates
and removal obvious.

## Install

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

## Enable

Reopen Rune. It detects the new plugin and asks whether to enable it: choose **Enable**. The plugin
appears as **Usage** with id `opencode-rune-usage` in **Settings → Extensions → Plugins**.

Rune already ships a built-in plugin with the same dialog. Its id is `usage`, so both can run at
once and you will see two **View usage** commands. Disable the built-in one if you only want this
copy. The host refuses a user plugin that reuses the built-in id, which is why this copy has a
different one.

## Verify

1. Open the command palette and run **View usage**.
2. Confirm the dialog shows the Go windows and the Console section (or their empty states).
3. Open the model picker and check the badges next to paid models.

## Update

```bash
cd <plugin directory>
git pull
```

Reopen Rune when the manifest or a `.luau` file changes; hot reload applies to running builds that
enable `--plugin-hot`.

## Uninstall

Delete the folder and disable the plugin in Rune settings. The plugin keeps no files outside its
own folder.
