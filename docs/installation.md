# Installation

The plugin is a folder of JavaScript modules. Rune loads it from the user plugin directory, or from OpenCode's plugin cache folder when it was installed with `opencode plugin add`. There is no build step.

## Requirements

- Official OpenCode (Rune). Current builds load `init.js`.
- A connected OpenCode server.
- OpenCode Go, if you want the quota chip and the Limits view. The local token report works without it.
- An optional Console usage-read key, if you want the cross-device chart.

## Directory

| OS | Path |
| --- | --- |
| Windows | `%APPDATA%\rune-opencode\plugins\go-usage\` |
| Linux | `~/.local/share/rune-opencode/plugins/go-usage/` |
| macOS | `~/Library/Application Support/rune-opencode/plugins/go-usage/` |

The folder name should match the id `go-usage`. These paths are for manual installs only. A package installed with `opencode plugin add` lives in OpenCode's plugin cache folder, which changes on every update; do not copy it there by hand.

## Install

```sh
opencode plugin add github:anak1n-twelf/opencode-rune-usage#main
```

With `#main`, OpenCode Desktop checks for a newer commit at startup and every 24 hours, installs it and reloads the plugin. On first start, confirm **Go usage+** when OpenCode Desktop asks for its capabilities, and reload it in **Settings → Extensions → Plugins** or restart Rune if needed.

**Remove a manual copy first.** If a copy from the zip or a git clone is in the manual folder above, remove it before installing the package. In an isolated test with both present, the app showed one **Go usage+ 0.8.1** entry, **On**, with the local `go-usage` folder as its source; no duplicate-plugin error appeared. Removing the local copy leaves the package as the one that loads and updates.

### Manual install (zip)

Download `go-usage-*.zip` from the [latest release](https://github.com/anak1n-twelf/opencode-rune-usage/releases/latest) and extract it into `%APPDATA%\rune-opencode\plugins` (or the folder for your OS above). The zip contains the `go-usage` folder, so you end up with `.../plugins/go-usage/plugin.toml`. Restart Rune and enable **Go usage+** if it asks.

### Manual install (git clone)

```powershell
$dir = "$env:APPDATA\rune-opencode\plugins\go-usage"
git clone https://github.com/anak1n-twelf/opencode-rune-usage.git "$dir"
```

```bash
git clone https://github.com/anak1n-twelf/opencode-rune-usage.git \
  "$HOME/.local/share/rune-opencode/plugins/go-usage"
```

If the Windows folder is already a junction, update that checkout instead of cloning over it. A zip copy, a clone and the package share the ID `go-usage`: keep only one of them.

## Update and remove

With `#main`, the package is updated automatically at startup and every 24 hours. Without `#main`, run `opencode plugin update`. Remove the package with:

```sh
opencode plugin remove github:anak1n-twelf/opencode-rune-usage#main
```

A manual copy is updated with `git pull` inside the clone, or by extracting the newer zip. To remove a manual copy, delete the folder and disable **Go usage+** under **Settings → Extensions → Plugins**. Remove any manual copy before switching to the package. The built-in **Usage** plugin can stay.
