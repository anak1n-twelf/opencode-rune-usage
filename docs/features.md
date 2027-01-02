# Features

Go usage+ (`id = "go-usage"`) adds three surfaces. The built-in **Usage** plugin keeps the **View usage** dialog.

## Settings page

**Settings → Usage** (`report.nav`). Command **Open usage report**.

- Sources: **All** (OpenCode from the Console when connected, Claude and the rest from this computer, GPT also from Codex and Claude also from Claude Code; UTC days; buttons above the report show all providers, one or several), **This computer** (local session stats) and **Console** (workspace export, UTC days, up to 90 days).
- Ranges: past 24 hours, 7, 30 and 90 days. Console hides the 24-hour range.
- Measures: **Cost**, **Tokens**, **Limits**.
- Cost on this computer is list price per model. Cost on Console is what was charged. Go usage inside its allowance, free models and your own subscriptions show as $0.
- Token totals and the tokens-by-type legend always use a compact count. Dollars are only the charged amount, the list-price value and cache savings.
- The chart is one area series per provider. The pointer selects the nearest day, and the mark sits on that sample.
- Breakdown by model or by day, plus tool calls, success rate and median time when the stats include tools.
- **Display options** on the same page: which Go window the header number reads, whether chips show used or remaining (used by default), and whether the Go plan name is shown (off by default).

## Session header

Registered on `session.header`:

- Statistics chip: turns, steps, recent step speed and a tiny sparkline; its tooltip repeats the turn figures. Popover: a turn card with recent speed (big figure and sparkline), turn average TPS, turn output tokens and peak step speed, followed by LLM time, tool time, average time to first token, whole session TPS and the turn/step counts.
- Go chip: ring for the tighter of the 5-hour and weekly windows, monthly share in the centre, label from the chosen window. With **Show plan name** on, the Go chip and the sidebar block title use the plan name from the Console account (Go, Go Plus or Go Teams), for an OAuth account or an API key; off by default, and Go is the fallback.

A sidebar quota block is registered only where the host has `sidebar.footer` or the older bottom strip. The official 1.15 app has neither, so that block stays off and its setting is hidden.

When the server returns no Go limits because the active OpenCode connection is an API key, the chip, sidebar block, titlebar pill, panel and report read the same Go windows and Console budgets directly from `opencode.ai` with that key (in memory; never stored or logged). The workspace id comes from the provider config headers when available; without it the workspace label/URL are omitted and both endpoints are still requested without an org header. A 403 from budgets means no budgets; a 403 from Go means no Go windows in this workspace. The built-in Usage dialog and Settings meter still use the server endpoint.

## Claude limits

When **Claude Agent** is connected in OpenCode, the header chip, titlebar ring, sidebar block, popover and
side panel also show the Claude plan's 5-hour and weekly windows. The header chip shows only the provider of the model selected
in the composer, and nothing for a provider other than Go, Claude or GPT. Claude is drawn as two upright bars (5 hours, week)
instead of Go's ring. Claude Code itself reports them (`/usage`, no tokens spent), every ten minutes while shown. Needs a recent Claude Code. Windows only. With
several account folders, only the first one is read. The Settings report's **Limits** view shows them too.

## GPT limits

When ChatGPT is connected in OpenCode (not an API key), the popover, sidebar block and side panel also show its plan
windows. A GPT model selected in the composer gives the header chip GPT's glyph: two horizontal bars, 5 hours on top and the
week below. The titlebar is unchanged and still shows only Go and Claude. Codex CLI reports them, so it has to be installed
and signed in with the same ChatGPT account. Read every ten minutes while shown. Windows only.

## Side panel

**Open Go usage**, shortcut `Ctrl+Alt+U`, with a session open.

- Go windows with pace (ahead, even, under, idle, limited) and a reset countdown.
- This session's statistics.
- Your usage for today, 7 days or 30 days, an activity graph, tokens by type, models and tools.

## Console connection

Optional. The report explains how to create a Usage › Read key. The key is checked against the Console, then kept in the system's credential store. Disconnect removes it.
