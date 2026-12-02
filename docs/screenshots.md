# Screenshots

Every image in `docs/images/` is a real, offscreen render of the Usage dialog by Rune itself — not a
mockup and not an image of the Electron app. They were produced with the storybook scene that
upstream ships for this plugin (`apps/desktop/src/stories/usage.rs`, `Dialogs/Usage`), whose fixture
uses a synthetic **Acme** workspace with sample Go percentages and budget amounts.

| Image | Story variant | Theme | What it shows |
| --- | --- | --- | --- |
| `usage-dialog.png` | Default | Dark | Three Go windows and two Console budgets |
| `usage-dialog-light.png` | Default | Light | The same dialog following the light theme |
| `usage-budget-reached.png` | Model budget reached | Dark | Reached budget, paused models and **Switch model** |
| `usage-out-of-credits.png` | Out of credits | Dark | Workspace-out-of-credits callout |
| `usage-signed-out.png` | Signed out | Dark | Signed-out empty state |

## Regenerating

From a Rune build that includes `Dialogs/Usage` (for example `opencode-desktop.exe` in the fork):

```powershell
$exe  = 'path\to\opencode-desktop.exe'
$script = 'usage-replay.json'   # {"events":[{"t":0.3,"type":"key","name":"R"}]}
& $exe --playground 'Dialogs/Usage' --variant 1 `
  --snap docs/images/usage-dialog.png `
  --script $script --at 1.2 --crop story-usage `
  --size 1280x640 --scale 2 --theme dark --settle
```

`--variant` selects the story row: 1 Default, 2 Per model, 3 Model budget reached,
4 Workspace budget reached, 5 Out of credits, 6 No budgets, 7 Signed out. The script presses **R**
(*Replay*) so the story installs its preview data before the snapshot. `--crop story-usage` keeps
only the dialog stage; `--theme dark|light` selects the appearance.

## Privacy

The fixture contains only synthetic data: workspace **Acme**, example model names, invented limits
and spend, and a dummy activity URL. No real account, API key, session title, prompt, path or
session id appears in any screenshot.
