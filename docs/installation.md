# Installation

The plugin is a folder of JavaScript modules with Luau twins. Rune loads it from the user plugin directory. There is no build step.

## Requirements

- Official OpenCode (Rune). Current builds load `init.js`; older Luau builds (contract 1.13 or newer) load `init.luau`.
- A connected OpenCode server.
- OpenCode Go, if you want the quota chip and the Limits view. The local token report works without it.
- An optional Console usage-read key, if you want the cross-device chart.

## Directory

| OS | Path |
| --- | --- |
| Windows | `%APPDATA%\rune-opencode\plugins\go-usage\` |
| Linux | `~/.local/share/rune-opencode/plugins/go-usage/` |
| macOS | `~/Library/Application Support/rune-opencode/plugins/go-usage/` |

The folder name should match the id `go-usage`.

## Install

```powershell
$dir = "$env:APPDATA\rune-opencode\plugins\go-usage"
git clone https://github.com/anak1n-twelf/opencode-rune-usage.git "$dir"
```

```bash
git clone https://github.com/anak1n-twelf/opencode-rune-usage.git \
  "$HOME/.local/share/rune-opencode/plugins/go-usage"
```

If the Windows folder is already a junction, update that checkout instead of cloning over it. Rune loads each plugin once. Two copies of the same id will fight.

## Update and remove

`git pull` inside the clone. To remove it, delete the folder and disable **Go usage+** under **Settings → Extensions → Plugins**. The built-in **Usage** plugin can stay.
