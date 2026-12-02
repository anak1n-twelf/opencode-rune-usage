# Features

This is every section, state and number the Usage plugin renders. The UI is native Rune: the host
draws the dialog chrome, buttons and scrollbars; the plugin only contributes `ui.*` nodes.

## Command palette

| Field | Value |
| --- | --- |
| Title | **View usage** |
| Description | See your OpenCode Go allowance and Console budgets |
| Id | `opencode-rune-usage.view` |
| Enabled | A composer session is active |

The command sits at palette order `560`, matching the upstream built-in's canonical slot.

## Dialog

The dialog is `normal` size, standard layer, 12 pt radius, with the host scrollbar hidden because
the body lays itself out. Its title is **Usage** and its close button is host-drawn.

### Usage section

One row per OpenCode Go window:

| Window | Label |
| --- | --- |
| Rolling | Rolling window |
| Weekly | Weekly window |
| Monthly | Monthly window |

Each row shows the used percentage (`roundInt`, so 12.6 reads `13%`) and a countdown to reset.
Countdowns render as minutes, hours + minutes, or days + hours. A single timer is scheduled for the
next minute boundary where any of the three labels changes; no per-frame wakeups.

### Console section

The server's budgets are ranked by remaining amount (stable ascending, ties keep server order).
Each row shows:

- **Label**: all spend, a vendor list, a price floor, picked model names, or each model.
- **Sharing**: just you, shared by everyone in the workspace, or shared with your group.
- **Status**: amount left or **Budget reached**, with `spent of limit` detail.
- **Notes**: runs out first; paused; includes web search; paused by a workspace or personal budget;
  current model.
- **Progress**: filled track colored by the app's semantic tokens.

Money uses the interface locale's USD currency pattern. Amounts under one cent read `<$0.01`; whole
amounts drop the decimals.

### Callout

| Condition | Callout |
| --- | --- |
| Last session failed with HTTP 402 | Workspace is out of credits |
| A shared budget that covers all spend is reached | Workspace budget paused, with reset time |
| A personal all-spend budget is reached | Personal budget paused, with reset time |

### Action row

- When a non-per-model budget is reached: **Other models still work** with a switch-model button.
- When a per-model budget is reached: **Each model has its own …**, naming the model with the most
  room when one exists.

**Switch model** closes the dialog and runs the host's `model` command.

### Footer

- Next reset: `Resets Nov 1 at 12:00 AM (GMT-7)`.
- Budgets reset time when that is earlier.
- Credits-only state when no budgets are reported.
- **View details** opens the workspace usage URL with `System:OpenExternal`.

## Model badges

For every paid model, the plugin computes the tightest applicable remaining budget. Budgets that
cover all spend count only for models served by OpenCode Console; budgets with explicit models count
for those ids. The badge reads `{{amount}} left` or **Budget reached**, and reached badges are
critical. Badges refresh when the catalog, model picker, routed session or server changes, and after
a successful session step for the routed session.

## Empty and error states

| State | What you see | Recovery |
| --- | --- | --- |
| `loading` | Loading placeholder | Automatic |
| `refreshing` | Previous cached limits | Automatic |
| `ready` | Full dialog | — |
| `signed-out` | Signed-out message | Sign in on the server |
| `failed` | **Couldn't load usage** | **Try again** |
