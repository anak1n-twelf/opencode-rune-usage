# Installation

The plugin is a folder of JavaScript modules. OpenCode Desktop loads it from the user plugin directory, or through the package manifest. There is no build step.

## Requirements

- Official OpenCode Desktop. Current builds load `init.js`.
- A connected OpenCode server.
- OpenCode Go, if you want the quota chip and the Limits view. The local token report works without it.
- An optional Console usage-read key, if you want the cross-device chart.

## Directory

| OS | Path |
| --- | --- |
| Windows | `%APPDATA%\rune-opencode\plugins\go-usage\` |
| Linux | `~/.local/share/rune-opencode/plugins/go-usage/` |
| macOS | `~/Library/Application Support/rune-opencode/plugins/go-usage/` |

The folder name should match the id `go-usage`. This is the fallback when `opencode plugin add` is not available.

## Quickstart

```bash
opencode plugin add github:anak1n-twelf/opencode-rune-usage#main
```

`package.json` exports `./gui-experimental` at `plugin.toml`. Run the same command again to update.

## Manual install

```powershell
$dir = "$env:APPDATA\rune-opencode\plugins\go-usage"
git clone https://github.com/anak1n-twelf/opencode-rune-usage.git "$dir"
```

```bash
git clone https://github.com/anak1n-twelf/opencode-rune-usage.git \
  "$HOME/.local/share/rune-opencode/plugins/go-usage"
```

If the Windows folder is already a junction, update that checkout instead of cloning over it. OpenCode Desktop loads each plugin once. Two copies of the same id will fight.

## Update and remove

Update with `opencode plugin add github:anak1n-twelf/opencode-rune-usage#main`, or `git pull` inside the manual clone. To remove it, delete the folder and disable **Go usage+** under **Settings → Extensions → Plugins**. The built-in **Usage** plugin can stay.
