# Features

Go usage+ (`id = "go-usage"`) adds three surfaces. The built-in **Usage** plugin keeps the **View usage** dialog.

## Settings page

**Settings → Usage** (`report.nav`). Command **Open usage report**.

- Sources: **This computer** (local session stats) and **Console** (workspace export, UTC days, up to 90 days).
- Ranges: past 24 hours, 7, 30 and 90 days. Console hides the 24-hour range.
- Measures: **Cost**, **Tokens**, **Limits**.
- Cost on this computer is list price per model. Cost on Console is what was charged. Go usage inside its allowance, free models and your own subscriptions show as $0.
- Token totals and the tokens-by-type legend always use a compact count. Dollars are only the charged amount, the list-price value and cache savings.
- The chart is one area series per provider. The pointer selects the nearest day, and the mark sits on that sample.
- Breakdown by model or by day, plus tool calls, success rate and median time when the stats include tools.
- **Display options** on the same page: which Go window the header number reads, and whether chips show used or remaining.

## Session header

Registered on `session.header`:

- Statistics chip: turns, steps, recent step speed and a tiny sparkline; its tooltip repeats the turn figures. Popover: a turn card with recent speed (big figure and sparkline), turn average TPS, turn output tokens and peak step speed, followed by LLM time, tool time, average time to first token, whole session TPS and the turn/step counts.
- Go chip: ring for the tighter of the 5-hour and weekly windows, monthly share in the centre, label from the chosen window.

A sidebar quota block is registered only where the host has `sidebar.footer` or the older bottom strip. The official 1.15 app has neither, so that block stays off and its setting is hidden.

## Side panel

**Open Go usage**, shortcut `Ctrl+Alt+U`, with a session open.

- Go windows with pace (ahead, even, under, idle, limited) and a reset countdown.
- This session's statistics.
- Your usage for today, 7 days or 30 days, an activity graph, tokens by type, models and tools.

## Console connection

Optional. The report explains how to create a Usage › Read key. The key is checked against the Console, then stored encrypted with Windows DPAPI. Disconnect removes it.
