--!strict
-- Go usage+ for OpenCode Rune: what the built-in Usage plugin (a "View usage" dialog with the Go allowance and
-- Console budgets, plus model-picker badges) does not show. Ported from opencode-go-usage (OpenCode Desktop).
--
-- - session.header: the session statistics chip (tok/s; turns, LLM/tool time, TTFT and TPS in a popover);
-- - session.header: the Go quota chip (the tighter of 5-hour/weekly as a ring, used or remaining);
-- - sidebar.footer: the Go quota block above the sidebar footer, as Desktop mounts it;
-- - Settings: the usage report (local stats or the Console export, charts, breakdowns, tools, pace) and the
--   display preferences.

local plugin = require("@opencode/plugin")
local ui = require("@opencode/ui")
local model = require("@self/model")
local Limits = require("@self/limits")
local SS = require("@self/sessionstats")
local util = require("@self/util")
local consoleLib = require("@self/console")
local Report = require("@self/report")

local CHIP_TEXT = table.freeze({ size = 12, color = "text-muted", tabular = true, noWrap = true })
local ROW_LABEL = table.freeze({ size = 12, color = "text-weak" })
local ROW_VALUE = table.freeze({ size = 12, color = "text-strong", tabular = true, textAlign = "end" })

return plugin.defineWindow(function(ctx)
	local f = util.new(ctx)
	local sessions = ctx:GetService("Sessions")
	local system = ctx:GetService("System")
	local popover = ctx:GetService("Popover")
	local layout = ctx:GetService("Layout")
	local commands = ctx:GetService("Commands")
	local store = ctx:GetService("Store")

	-- What the header chip and the bottom strip show; the defaults are what Desktop's version showed.
	local display = store:Value("displayPreferences", { chip = "remaining", sidebar = "remaining", number = "monthly" })
	-- A store of its own: `sidebarPreferences` held the bottom strip's switch, a surface this panel no
	-- longer has, and an explicit false there would hide the new block.
	local bottomPrefs = store:Value("sidebarQuota", { showQuota = true })

	local limits = Limits.new(ctx)
	local statsStore = SS.newStore(ctx)
	-- Contract numbers are not capabilities: official Rune 1.15 reports 1.15 but lacks the fork's
	-- Layout:OpenSession. Use it as the fork signal for fork-only services and slots.
	local forkOk, forkFn = pcall(function()
		return (layout :: any).OpenSession
	end)
	local forkHost = forkOk and type(forkFn) == "function"
	local major, minor = string.match(ctx.contract, "^(%d+)%.(%d+)")
	local has114 = tonumber(major) == 1 and (tonumber(minor) or 0) >= 14
	-- A plugin popover is bare unless `PopoverSpec.surface` asks for the host's card, and official Rune
	-- has no such field: its popovers draw no frame at all. There the plugin draws the app's card
	-- itself; the fork asks the host, so the glass and the elevation stay the app's.
	local function popoverCard(content: any): any
		if forkHost then
			return content
		end
		return ui.box({ radius = 12, border = "border-weak", fill = "surface-1", shadow = "floating" }, { content })
	end
	-- The sidebar quota block exists only where the host has sidebar.footer (fork) or the 1.13
	-- bottom strip. Official 1.15 has neither, so its settings are not shown at all.
	local hasQuotaStrip = forkHost or not has114
	local report = Report.new(ctx, { fmt = f, limits = limits, display = display, bottom = bottomPrefs, showBottom = hasQuotaStrip })

	-- A calm clock for the reset countdowns: one redraw every 30 seconds, stopped as the plugin goes away.
	local clock = ctx:CreateSignal()
	local disposed = false
	ctx.Disposing:Connect(function()
		disposed = true
	end)
	task.spawn(function()
		while not disposed do
			task.wait(30)
			if not disposed then
				clock:Fire()
			end
		end
	end)

	local function openReport()
		layout:OpenSettings("report")
	end

	local function routedDir(): string?
		local routed = sessions:Routed()
		return routed and routed.directory or nil
	end

	---------------------------------------------------------------------------------------------------------------
	-- Session statistics chip

	local function statsFor(sessionId: string): (any?, number?)
		local s = sessions:Get(sessionId)
		if not s then
			return nil, nil
		end
		return statsStore.get(s.serverId, sessionId, s.messagesVersion)
	end

	local function countsText(stats: any): string
		return f.t("stats.counts", { turns = stats.turns, steps = stats.steps })
	end

	local function renderStatsChip(view: any, props: any): any
		local sessionId = props.sessionId
		if not sessionId then
			return nil
		end
		local stats, turnTps = statsFor(sessionId)
		local _ = statsStore.changed:Version()
		if not stats or stats.steps == 0 then
			return nil
		end
		local speed = turnTps or SS.sessionTps(stats)
		local counts = countsText(stats)
		local key = "gu-stats-" .. sessionId
		local label = if speed then counts .. " · " .. f.tps(speed) else counts
		-- The slot's root element takes the slot's own id, so the anchor (keyed) element sits inside a wrapper.
		return ui.row({ align = "center" }, { ui.button({
			key = key,
			icon = "window-analytics",
			text = if props.compact then nil else (if speed then f.tps(speed) else counts),
			variant = "ghost-muted",
			size = "small",
			label = label,
			help = label,
			onPress = view:Handler(function()
				popover:Toggle({ id = "stats", anchorKey = key, triggerKey = key, side = "bottom", align = "end", data = { sessionId = sessionId } })
			end),
		}) })
	end

	-- A label that may wrap on a narrow popover or panel, and a value that never does: the two share the
	-- row instead of running past its edge, which is how the counts and the TPS figures used to get clipped.
	local ROW_LABEL_WRAP = table.freeze({ size = 12, color = "text-weak", wrap = true, grow = 1, shrink = true, minW = 0 })
	local ROW_VALUE_FIXED = table.freeze({ size = 12, color = "text-strong", tabular = true, textAlign = "end", noWrap = true })

	local function detailRow(label: string, value: string): any
		return ui.row({ key = label, gap = 12, justify = "between" }, {
			ui.text(label, ROW_LABEL_WRAP),
			ui.text(value, ROW_VALUE_FIXED),
		})
	end

	-- The statistics on their own, without a card: the popover frames them and the side panel sets them
	-- under its own "This session" heading.
	local function statsContent(stats: any, turnTps: number?, withTitle: boolean): any
		local rows = {}
		if stats.llmMs > 0 then
			table.insert(rows, detailRow(f.t("stats.llm"), SS.formatDuration(stats.llmMs)))
		end
		if stats.toolMs > 0 then
			table.insert(rows, detailRow(f.t("stats.tool"), SS.formatDuration(stats.toolMs)))
		end
		if stats.ttftSteps > 0 then
			table.insert(rows, detailRow(f.t("stats.ttft"), SS.formatDuration(stats.ttftMs / stats.ttftSteps)))
		end
		if turnTps then
			table.insert(rows, detailRow(f.t("stats.tpsTurn"), f.tps(turnTps)))
		end
		local sessionTps = SS.sessionTps(stats)
		if sessionTps then
			table.insert(rows, detailRow(f.t("stats.tps"), f.tps(sessionTps)))
		end
		local children = {}
		if withTitle then
			table.insert(children, ui.row({ gap = 6, align = "center", shrink = true, minW = 0 }, {
				ui.icon("window-analytics", { color = "icon-weak" }),
				ui.text(f.t("stats.title"), { size = 13, weight = "semibold", color = "text-strong", truncate = true }),
			}))
		end
		-- The counts keep their own line: beside the title they pushed it out of the popover and off the panel.
		table.insert(children, ui.text(countsText(stats), { size = 11, color = "text-weak", tabular = true }))
		if withTitle then
			table.insert(children, ui.divider())
		end
		table.insert(children, ui.col({ gap = 6 }, rows))
		return ui.col({ gap = if withTitle then 8 else 10 }, children)
	end

	local function renderStatsPopover(_view: any, props: any): any
		local sessionId = props.data and props.data.sessionId
		if type(sessionId) ~= "string" then
			return nil
		end
		local stats, turnTps = statsFor(sessionId)
		local _ = statsStore.changed:Version()
		if not stats then
			return popoverCard(ui.col({ pad = 12 }, { ui.shimmer(f.t("stats.title"), ROW_LABEL) }))
		end
		return popoverCard(ui.col({ pad = 12 }, { statsContent(stats, turnTps, true) }))
	end

	---------------------------------------------------------------------------------------------------------------
	-- Go quota chip

	local function resetText(resetsAt: number, now: number): string
		local left = resetsAt - now
		return if left < 60_000 then f.t("resets.soon") else f.t("resets.in", { duration = model.duration(left) })
	end

	local function shownText(w: any, mode: string): string
		if w.limited then
			return f.t("pace.limited")
		end
		return f.t(if mode == "used" then "used" else "left", { percent = math.floor(model.shownPercent(w, mode) + 0.5) })
	end

	-- Desktop's 16px ring (chip.tsx `Ring`): a track, the short window's share as an arc from twelve o'clock and,
	-- in the centre, the monthly share as a small pie. Drawn as SVG so it looks as it did, not as a loading spinner.
	local theme = ctx:GetService("Theme")
	local images = ctx:GetService("Images")
	local ringCache: { [string]: any } = {}
	local ringCount = 0

	local function rgbOpacity(color: string, alpha: number): (string, number)
		local hex = theme:Resolve(color :: any)
		local rgb = string.sub(hex, 1, 7)
		local a = if #hex >= 9 then (tonumber(string.sub(hex, 8, 9), 16) or 255) / 255 else 1
		return rgb, a * alpha
	end

	local function levelInk(level: number): (string, number)
		if level >= 2 then
			return rgbOpacity("status-danger", 1)
		elseif level == 1 then
			return rgbOpacity("status-warning", 1)
		end
		return rgbOpacity("text-base", 0.62)
	end

	local function fmt(n: number): string
		local s = string.format("%.3f", n)
		s = string.gsub(s, "0+$", "")
		s = string.gsub(s, "%.$", "")
		return s
	end

	local function sectorPath(cx: number, cy: number, r: number, percent: number): string
		local share = math.clamp(percent, 0, 100) / 100
		if share <= 0 then
			return ""
		end
		if share >= 1 then
			return `M{fmt(cx)} {fmt(cy - r)}A{fmt(r)} {fmt(r)} 0 1 1 {fmt(cx)} {fmt(cy + r)}A{fmt(r)} {fmt(r)} 0 1 1 {fmt(cx)} {fmt(cy - r)}Z`
		end
		local angle = share * 2 * math.pi
		local x = cx + r * math.sin(angle)
		local y = cy - r * math.cos(angle)
		return `M{fmt(cx)} {fmt(cy)}L{fmt(cx)} {fmt(cy - r)}A{fmt(r)} {fmt(r)} 0 {if share > 0.5 then 1 else 0} 1 {fmt(x)} {fmt(y)}Z`
	end

	local function ringImage(percent: number, level: number, inner: { percent: number, level: number }?): any
		local size, c = 16, 8
		local r = c - 1
		local circ = 2 * math.pi * r
		local track, trackA = rgbOpacity("text-base", 0.09)
		local ink, inkA = levelInk(level)
		local p = math.clamp(percent, 0, 100)
		local parts = {
			`<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 {size} {size}" fill="none">`,
			`<circle cx="{c}" cy="{c}" r="{r}" stroke="{track}" stroke-opacity="{fmt(trackA)}" stroke-width="2"/>`,
		}
		if p > 0 then
			table.insert(parts, `<circle cx="{c}" cy="{c}" r="{r}" stroke="{ink}" stroke-opacity="{fmt(inkA)}" stroke-width="2" stroke-linecap="round" stroke-dasharray="{fmt(circ)} {fmt(circ)}" stroke-dashoffset="{fmt(circ * (1 - p / 100))}" transform="rotate(-90 {c} {c})"/>`)
		end
		if inner then
			local dot = math.max(2, r - 3.25)
			local dotInk, dotA = levelInk(inner.level)
			table.insert(parts, `<circle cx="{c}" cy="{c}" r="{fmt(dot)}" fill="{track}" fill-opacity="{fmt(trackA)}"/>`)
			local d = sectorPath(c, c, dot, inner.percent)
			if d ~= "" then
				table.insert(parts, `<path d="{d}" fill="{dotInk}" fill-opacity="{fmt(dotA)}"/>`)
			end
		end
		table.insert(parts, "</svg>")
		local svg = table.concat(parts)
		local id = ringCache[svg]
		if id == nil then
			if ringCount >= 48 then
				for _, old in ringCache do
					images:Release(old)
				end
				table.clear(ringCache)
				ringCount = 0
			end
			id = images:FromSvg(svg)
			if id ~= nil then
				ringCache[svg] = id
				ringCount += 1
			end
		end
		return id
	end

	local function renderQuotaChip(view: any, props: any): any
		local entry = limits.want(props.directory or routedDir(), Limits.SLOW)
		local _ = limits.changed:Version() + clock:Version() + display:Version()
		local now = system:Now()
		local windows = model.viewWindows(entry.info, now)
		local short, month = model.chipReadings(windows)
		if not short then
			return nil
		end
		local prefs = display:Get()
		local mode = prefs.chip or "remaining"
		local numbered = (if prefs.number == "short" then short else (month or short)) :: model.WindowView
		local limited = short.limited or (month ~= nil and month.limited)
		local level = math.max(short.level, if month then month.level else 0)
		local text = if limited
			then f.t("chip.limited")
			else f.t(if mode == "used" then "chip.label" else "chip.labelLeft", { percent = math.floor(model.shownPercent(numbered, mode) + 0.5) })
		local summary = { f.t("chip.title") }
		for _, w in windows do
			table.insert(summary, f.t("window." .. w.key) .. ": " .. shownText(w, mode) .. " · " .. resetText(w.resetsAt, now))
		end
		local key = "gu-quota-" .. (props.sessionId or "")
		local ring = ringImage(
			model.shownPercent(short, mode),
			short.level,
			if month then { percent = model.shownPercent(month, mode), level = month.level } else nil
		)
		local children = {
			if ring ~= nil
				then ui.image({ image = ring, w = 16, h = 16 })
				else ui.progressCircle({
					percentage = model.shownPercent(short, mode),
					size = 16,
					strokeWidth = 2,
					progress = model.levelColor(short.level),
				}),
		}
		if not props.compact then
			table.insert(children, ui.text(text, CHIP_TEXT, { color = if level >= 2 then "status-danger" elseif level == 1 then "status-warning" else "text-muted" }))
		end
		return ui.row({ align = "center" }, { ui.row({
			key = key,
			gap = 6,
			px = 8,
			h = 28,
			radius = 6,
			align = "center",
			hover = "surface-hover",
			press = "surface-press",
			role = "button",
			focusable = true,
			label = f.t("chip.title"),
			help = table.concat(summary, "\n"),
			onPress = view:Handler(function()
				popover:Toggle({ id = "quota", anchorKey = key, triggerKey = key, side = "bottom", align = "end", data = { directory = props.directory } })
			end),
		}, children) })
	end

	local function renderQuotaPopover(view: any, props: any): any
		local dir = props.data and props.data.directory or routedDir()
		local entry = limits.want(dir, Limits.SLOW)
		local _ = limits.changed:Version() + clock:Version() + display:Version()
		local now = system:Now()
		local mode = display:Get().chip or "remaining"
		local rows = {}
		for _, w in model.viewWindows(entry.info, now) do
			local shown = model.shownPercent(w, mode)
			table.insert(rows, ui.col({ key = w.key, gap = 4 }, {
				ui.row({ justify = "between", gap = 16 }, {
					ui.text(f.t("window." .. w.key), ROW_LABEL, { color = "text-base" }),
					ui.text(shownText(w, mode), ROW_VALUE, { color = if w.level >= 2 then "status-danger" elseif w.level == 1 then "status-warning" else "text-strong" }),
				}),
				ui.row({ w = "full", h = 4, radius = 2, fill = "surface-3", clip = true }, {
					ui.box({ h = 4, grow = math.max(shown, 0.0001), fill = model.levelColor(w.level) }),
					ui.box({ h = 4, grow = math.max(100 - shown, 0.0001) }),
				}),
				ui.row({ justify = "between", gap = 16 }, {
					ui.text(f.t("pace." .. w.pace), { size = 11, color = "text-weaker" }),
					ui.text(resetText(w.resetsAt, now), { size = 11, color = "text-weaker" }),
				}),
			}))
		end
		return popoverCard(ui.col({ pad = 12, gap = 10, minW = 260 }, {
			ui.text(f.t("chip.title"), { size = 13, weight = "semibold", color = "text-strong" }),
			ui.col({ gap = 10 }, rows),
			ui.row({ gap = 6, justify = "end" }, {
				ui.button({
					key = "gu-quota-details",
					text = f.t("chip.details"),
					variant = "ghost-muted",
					size = "small",
					onPress = view:Handler(function()
						popover:Close()
						-- The built-in Usage plugin's dialog: the full allowance and budgets.
						if not commands:Run("usage.view") then
							openReport()
						end
					end),
				}),
				ui.button({
					key = "gu-quota-report",
					text = f.t("chip.report"),
					variant = "neutral",
					size = "small",
					onPress = view:Handler(function()
						popover:Close()
						openReport()
					end),
				}),
			}),
		}))
	end

	---------------------------------------------------------------------------------------------------------------
	-- Sidebar quota (Desktop's sidebar block above the footer)

	-- Contract 1.14 (our Rune build) adds the `sidebar.footer` slot and the `icon` titlebar variant.

	-- Desktop's sidebar quota (sidebar.tsx): a heading with what the numbers mean, then one line per window, the
	-- tightest window's reset beside its number. Above the sidebar's footer, where Desktop mounted it.
	local function renderSidebarQuota(view: any, _props: any): any
		local _ = limits.changed:Version() + clock:Version() + display:Version() + bottomPrefs:Version()
		-- Shown unless the user turned it off: an older store that never held the key keeps its default.
		if bottomPrefs:Get().showQuota == false then
			return nil
		end
		local entry = limits.want(routedDir(), Limits.SLOW)
		local now = system:Now()
		local windows = model.viewWindows(entry.info, now)
		if #windows == 0 then
			return nil
		end
		local mode = display:Get().sidebar or "remaining"
		local most = model.tightest(windows)
		local rows = {
			ui.row({ key = "head", gap = 6, justify = "between", align = "end", mb = 2 }, {
				ui.text(f.t("sidebar.title"), { size = 12, weight = "semibold", color = "text-base" }),
				ui.text(f.t(if mode == "used" then "sidebar.used" else "sidebar.remaining"), { size = 12, color = "text-weak" }),
			}),
		}
		for _, w in windows do
			local tone = model.usedTone(w)
			local right = {}
			-- Desktop puts the tightest window's reset beside its number, the number last (`sidebar.tsx`).
			if most and most.key == w.key then
				local left = w.resetsAt - now
				table.insert(right, ui.text(
					if left > 0 then f.t("sidebar.resets", { duration = model.duration(left) }) else f.t("sidebar.resetsSoon"),
					{ size = 12, color = "text-weak", truncate = true, shrink = true, textAlign = "end" }
				))
			end
			table.insert(right, ui.text(tostring(math.floor(model.shownPercent(w, mode) + 0.5)) .. "%", {
				size = 12,
				weight = "semibold",
				tabular = true,
				textAlign = "end",
				minW = 30,
				color = if tone == "danger" then "status-danger" elseif tone == "warning" then "status-warning" else "text-strong",
			}))
			table.insert(rows, ui.row({ key = w.key, gap = 8, justify = "between", align = "center" }, {
				ui.text(f.t("sidebar." .. w.key), { size = 12, color = "text-weak", noWrap = true }),
				ui.row({ gap = 8, align = "center", justify = "end", shrink = true }, right),
			}))
		end
		return ui.col({
			key = "gu-sidebar-quota",
			w = "full",
			gap = 4,
			px = 8,
			pt = 8,
			pb = 4,
			radius = 6,
			hover = "surface-hover",
			role = "button",
			label = f.t("chip.title"),
			onPress = view:Handler(function()
				layout:TogglePanel("usage")
			end),
		}, rows)
	end


	---------------------------------------------------------------------------------------------------------------
	-- Contributions

	ctx:AddSlot({ id = "stats", at = "session.header", order = -20, render = renderStatsChip })
	ctx:AddSlot({ id = "quota", at = "session.header", order = -10, render = renderQuotaChip })
	-- Desktop's sidebar quota lives above the sidebar's footer (`sidebar.tsx` mounts it before
	-- `vertical-tabs-footer`). `sidebar.footer` is fork-only; the official 1.15 has neither that
	-- slot nor a sidebar quota, so it registers nothing and hides the related settings. Only the
	-- 1.13 fallback still uses the bottom strip.
	if forkHost then
		local addedFooter = pcall(function()
			ctx:AddSlot({ id = "sidebar", at = "sidebar.footer", render = renderSidebarQuota })
		end)
		if not addedFooter then
			ctx:AddSlot({ id = "sidebar", at = "window.bottom", render = renderSidebarQuota })
		end
	elseif not has114 then
		ctx:AddSlot({ id = "sidebar", at = "window.bottom", render = renderSidebarQuota })
	end
	local statsSpec: any = { id = "stats", title = f.t("stats.title"), width = 300, render = renderStatsPopover }
	local quotaSpec: any = { id = "quota", title = f.t("chip.title"), width = 300, render = renderQuotaPopover }
	if forkHost then
		-- The app's popover card and material, as Desktop's Popover draws them. Fork-only: official
		-- Rune has no `surface` field, so there `popoverCard` draws the card instead (below).
		statsSpec.surface = true
		quotaSpec.surface = true
	end
	ctx:AddPopover(statsSpec)
	ctx:AddPopover(quotaSpec)

	local reportEntries: { any } = {
		{ id = "display", title = f.t("display.title"), keywords = "chip header used remaining monthly weekly bottom usado restante mensual semanal barra" },
	}
	if hasQuotaStrip then
		table.insert(reportEntries, { id = "quota", title = f.t("sidebar.showQuota") })
	end
	ctx:AddSettingsPage({
		id = "report",
		title = f.t("report.nav"),
		description = f.t("report.description"),
		icon = "usage",
		entries = reportEntries,
		render = report.render,
		renderActions = report.renderActions,
	})

	ctx:AddCommand({
		id = "report",
		title = f.t("command.report"),
		description = f.t("report.description"),
		keywords = "usage report tokens cost chart opencode go console informe uso coste grafico",
		run = openReport,
	})
	ctx:AddCommand({
		id = "refresh",
		title = f.t("command.refresh"),
		keywords = "opencode go usage limits quota refresh uso limites cuota actualizar",
		run = function()
			task.spawn(limits.refresh, routedDir() or "")
		end,
	})
	if forkHost then
		-- Fork only: Rune draws this as a round icon at the foot of the left sidebar. The
		-- official app keeps the report in Settings and the command palette instead.
		ctx:AddTitlebarItem({
			id = "usage",
			show = function()
				local item: any = { label = f.t("report.nav"), title = f.t("command.report"), icon = "usage" }
				if has114 then
					item.variant = "icon"
				end
				return item
			end,
			run = openReport,
		})
	end

	---------------------------------------------------------------------------------------------------------------
	-- Your usage: the local stats for today, 7 or 30 days, as Desktop's UsagePanel shows them (panel.tsx Details).

	local server = ctx:GetService("Server")
	-- Its own Console client for the graph's cross-device days; the report has another for its export.
	local con = consoleLib.new(ctx)
	local usageChanged = ctx:CreateSignal()
	local USAGE_TTL = 60_000
	local usage = {
		range = "week",
		data = nil :: any,
		at = 0,
		loading = false,
		failed = false,
		gen = 0,
	}

	local function usageBounds(range: string): (number, number)
		local now = system:Now()
		if range == "today" then
			-- The local day so far, as Desktop's rangeBounds (midnight in the user's zone).
			local offset = system:UtcOffset(now) * 1000
			return now - ((now + offset) % 86_400_000), now
		end
		return now - (if range == "month" then 30 else 7) * 86_400_000, now
	end

	local function usageReload()
		local from, to = usageBounds(usage.range)
		usage.gen += 1
		local gen = usage.gen
		usage.loading = true
		task.spawn(function()
			local res = server:RequestAsync(
				"GET",
				string.format("/api/experimental/session/stats?from=%d&to=%d&tools=detail", from, to)
			)
			if disposed or gen ~= usage.gen then
				return
			end
			usage.loading = false
			usage.at = system:Now()
			if res.ok and type(res.json) == "table" and type(res.json.data) == "table" then
				usage.data = res.json.data
				usage.failed = false
			else
				usage.failed = true
			end
			usageChanged:Fire()
		end)
	end

	local function usageWant()
		if (usage.data == nil or system:Now() - usage.at > USAGE_TTL) and not usage.loading then
			usageReload()
		end
	end

	local function usagePick(range: string)
		if usage.range == range then
			return
		end
		usage.range = range
		usage.data = nil
		usage.at = 0
		usage.failed = false
		usageChanged:Fire()
	end

	-- The year behind the panel's contribution graph (panel.tsx): 52 full weeks back, Sunday first, in UTC.
	local i18n = ctx:GetService("I18n")
	local year = { data = nil :: any, at = 0, loading = false, gen = 0 }
	local YEAR_TTL = 300_000

	local function utcToday(): number
		local t = os.date("!*t", math.floor(system:Now() / 1000)) :: any
		return model.daysFromCivil(t.year, t.month, t.day)
	end

	local function heatBounds(): (number, number)
		local now = system:Now()
		local today = utcToday()
		-- 1970-01-01 was a Thursday: this lands on the Sunday of this week, then 51 weeks back.
		local sunday = today - (today + 4) % 7
		return (sunday - 51 * 7) * 86_400_000, now
	end

	local function dayKey(index: number): string
		return os.date("!%Y-%m-%d", index * 86_400) :: string
	end

	local function dayMs(date: string): number
		local y, m, d = string.match(date, "^(%d+)-(%d+)-(%d+)$")
		if not y or not m or not d then
			return 0
		end
		return model.daysFromCivil(tonumber(y) :: number, tonumber(m) :: number, tonumber(d) :: number) * 86_400_000
	end

	local function monthLabel(date: string): string
		-- "Nov 3" or "3 nov": the alphabetic run is the month's name in the interface language.
		local words = i18n:Date(dayMs(date) + 43_200_000, "monthDay")
		return string.match(words, "%a+") or (os.date("!%b", math.floor(dayMs(date) / 1000)) :: string)
	end

	local function yearReload()
		local from, to = heatBounds()
		year.gen += 1
		local gen = year.gen
		year.loading = true
		task.spawn(function()
			local res = server:RequestAsync(
				"GET",
				string.format("/api/experimental/session/stats?from=%d&to=%d&tools=none&timezone=UTC", from, to)
			)
			if disposed or gen ~= year.gen then
				return
			end
			year.loading = false
			year.at = system:Now()
			if res.ok and type(res.json) == "table" and type(res.json.data) == "table" then
				year.data = res.json.data
			end
			local activity = if year.data and type(year.data.activity) == "table" then year.data.activity else {}
			-- Console covers every device; merge its 90-day export by the larger count per UTC day, as
			-- panel.tsx's mergeActivityDays does.
			if con.connected() then
				local export = con.export("90d")
				if export.ok and type(export.csv) == "string" then
					local merged: { [string]: number } = {}
					for _, day in activity do
						if type(day.date) == "string" then
							merged[day.date] = day.steps or 0
						end
					end
					local remote: { [string]: number } = {}
					for _, row in consoleLib.parse(export.csv) do
						if row.day ~= "" then
							remote[row.day] = (remote[row.day] or 0) + row.requests
						end
					end
					for day, steps in remote do
						merged[day] = math.max(merged[day] or 0, steps)
					end
					local list = {}
					for day, steps in merged do
						table.insert(list, { date = day, steps = steps })
					end
					year.activity = list
				end
			end
			usageChanged:Fire()
		end)
	end

	local function yearWant()
		if (year.data == nil or system:Now() - year.at > YEAR_TTL) and not year.loading then
			yearReload()
		end
	end


	-- Model names come from the server's model list, a cached read safe in a render (report.luau's catalog).
	local function usageModelName(providerID: string, id: string): string
		local dir = routedDir()
		local q = if dir then "?location%5Bdirectory%5D=" .. server:EncodeUri(dir) else ""
		local models = server:Resource("/api/model" .. q, 1)
		local list = if models.json and type(models.json.data) == "table" then models.json.data else {}
		for _, m in list do
			if m.id == id and (m.providerID == providerID or providerID == "") then
				return m.name or id
			end
		end
		return id
	end

	local function usageTile(label: string, value: string, hint: string?): any
		local kids = {
			ui.text(label, { size = 11, color = "text-weak" }),
			ui.text(value, { size = 15, weight = "semibold", color = "text-strong", tabular = true }),
		}
		if hint then
			table.insert(kids, ui.text(hint, { size = 10, color = "text-weaker" }))
		end
		return ui.col({ gap = 2, grow = 1, shrink = true, minW = 0 }, kids)
	end

	-- The contribution graph: weeks of seven UTC days, the busiest day spread over four green levels.
	local HEAT = {
		{ "surface-3", 1.0 },
		{ "status-success", 0.28 },
		{ "status-success", 0.52 },
		{ "status-success", 0.76 },
		{ "status-success", 1.0 },
	}

	-- The days to draw: the merged console list, or a stats document's activity.
	local function heatWeeks(activity: { any }): { any }
		local counts: { [string]: number } = {}
		for _, day in activity do
			if type(day.date) == "string" then
				counts[day.date] = day.steps or 0
			end
		end
		local from = heatBounds()
		local fromDay = math.floor(from / 86_400_000)
		-- Runs to the Saturday that closes this week, so the last column is as tall as the rest: days
		-- still to come draw as empty squares rather than a ragged edge.
		local endDay = utcToday()
		endDay += 6 - (endDay + 4) % 7
		local days = {}
		local peak = 1
		for index = fromDay, endDay do
			local steps = counts[dayKey(index)] or 0
			peak = math.max(peak, steps)
			table.insert(days, { date = dayKey(index), steps = steps })
		end
		local weeks = {}
		local at = 1
		while at <= #days do
			local cells = {}
			for _ = 1, 7 do
				local day = days[at]
				if day then
					local level = if day.steps == 0 then 0 else math.min(4, math.max(1, math.ceil(day.steps / peak * 4)))
					table.insert(cells, { date = day.date, steps = day.steps, level = level })
					at += 1
				else
					table.insert(cells, { outside = true })
				end
			end
			table.insert(weeks, { days = cells })
		end
		-- A month's name on the first column that starts it, three columns clear of the last one.
		local lastMonth, lastLabel = "", -3
		for index, week in weeks do
			local firstDay = nil
			for _, cell in week.days do
				if not cell.outside and cell.date then
					firstDay = cell
					break
				end
			end
			if firstDay then
				local name = monthLabel(firstDay.date)
				local dayOfMonth = tonumber(string.sub(firstDay.date, 9, 10)) or 0
				if index == 1 or (dayOfMonth <= 7 and name ~= lastMonth and index - lastLabel >= 3) then
					week.month = name
					lastMonth = name
					lastLabel = index
				end
			end
		end
		return weeks
	end

	local function usageHeatmap(view: any, width: number): any?
		yearWant()
		local activity = year.activity
			or (if year.data and type(year.data.activity) == "table" then year.data.activity else {})
		local weeks = heatWeeks(activity)
		if #weeks == 0 then
			return nil
		end
		local total, first = 0, nil
		for _, week in weeks do
			for _, cell in week.days do
				total += cell.steps or 0
				if not first and not cell.outside and (cell.steps or 0) > 0 then
					first = cell.date
				end
			end
		end
		local cols = #weeks
		local panel = math.max(width or 420, 300)
		local gap = if panel >= 460 then 2 else 1
		local cellW = (panel - 32 - 22 - (cols - 1) * gap) / cols
		local cellH = math.max(4, math.min(9, math.floor(cellW + 0.5)))
		-- Month names pinned over the column each one starts.
		local months = {}
		for index, week in weeks do
			if week.month then
				table.insert(months, ui.text(week.month, {
					key = "m" .. index,
					size = 9,
					color = "text-weaker",
					noWrap = true,
					pin = { left = 22 + (index - 1) * (cellW + gap), top = 0 },
				}))
			end
		end
		local columns = {}
		for index, week in weeks do
			local cells = {}
			for dayIndex, cell in week.days do
				local entry = HEAT[(cell.level or 0) + 1]
				local fill, alpha = entry[1], entry[2]
				table.insert(cells, ui.box({
					key = index * 10 + dayIndex,
					w = "full",
					h = cellH,
					radius = 2,
					fill = fill,
					opacity = if cell.outside then 0 else alpha,
					help = if cell.outside or not cell.date
						then nil
						else f.t("activity.steps", { date = i18n:Date(dayMs(cell.date) + 43_200_000, "monthDay"), count = cell.steps or 0 }),
				}))
			end
			table.insert(columns, ui.col({ key = "w" .. index, gap = gap, grow = 1, minW = 0 }, cells))
		end
		local dayNames = { [2] = "activity.mon", [4] = "activity.wed", [6] = "activity.fri" }
		local dayLabels = {}
		for index = 1, 7 do
			local kids = {}
			if dayNames[index] then
				table.insert(kids, ui.text(f.t(dayNames[index]), { size = 9, color = "text-weaker", noWrap = true }))
			end
			table.insert(dayLabels, ui.box({ key = "d" .. index, h = cellH, justify = "center" }, kids))
		end
		local legend = { ui.text(f.t("activity.less"), { size = 10, color = "text-weak" }) }
		for level = 0, 4 do
			local entry = HEAT[level + 1]
			local fill, alpha = entry[1], entry[2]
			table.insert(legend, ui.box({ key = "l" .. level, w = 9, h = 9, radius = 2, fill = fill, opacity = alpha }))
		end
		table.insert(legend, ui.text(f.t("activity.more"), { size = 10, color = "text-weak" }))
		local connected = con.connected()
		local source = f.t(if connected then "activity.sourceBoth" else "activity.sourceLocal")
		if first then
			source ..= " · " .. f.t("activity.from", { date = i18n:Date(dayMs(first) + 43_200_000, "monthDayYear") })
		end
		local sourceNode
		if connected then
			sourceNode = ui.text(source, { size = 10, color = "text-weaker", grow = 1, shrink = true })
		else
			sourceNode = ui.box({
				key = "gu-heat-connect",
				role = "button",
				label = f.t("activity.connectConsole"),
				radius = 4,
				px = 3,
				py = 1,
				hover = "surface-hover",
				onPress = view:Handler(function()
					layout:OpenSettings("report")
				end),
			}, {
				ui.text(f.t("activity.connectConsole"), { size = 10, color = "text-weak" }),
			})
		end
		return ui.col({ w = "full", gap = 6 }, {
			ui.row({ w = "full", gap = 8, align = "center" }, {
				ui.text(f.t("section.activity"), { size = 11, weight = "semibold", color = "text-weak" }),
				ui.text(f.t("activity.total", { count = total }), { size = 10, color = "text-weaker" }),
			}),
			ui.box({ w = "full", h = 12 }, months),
			-- The day names ride in the grid's 22 pt start padding, so the squares take the full width.
			ui.box({ w = "full" }, {
				ui.col({ w = 18, gap = gap, pin = { left = 0, top = 0 } }, dayLabels),
				ui.row({ w = "full", gap = gap, pl = 22 }, columns),
			}),
			ui.row({ w = "full", gap = 8, align = "center", wrap = true, pt = 2 }, {
				sourceNode,
				ui.box({ grow = 1 }),
				ui.row({ gap = 3, align = "center" }, legend),
			}),
		})
	end

	local function usageTokens(data: any): any
		local t = data.tokens or {}
		local cache = t.cache or {}
		-- Desktop's panel legend (styles.css .gu-legend): input is the text colour at 70 %, output the
		-- accent, reasoning the accent at 45 %, and cache read an outlined swatch.
		-- The bar carries the fresh tokens only: panel.tsx's tokenParts() is input, output and reasoning,
		-- and the cache read is a legend swatch on its own. Putting the cache in the bar made its traffic
		-- (tens of times the fresh tokens) swallow the rest.
		local parts = {
			{ key = "input", label = f.t("tokens.input"), color = "text-strong", alpha = 0.70, value = t.input or 0 },
			{ key = "output", label = f.t("tokens.output"), color = "status-info", alpha = 1, value = t.output or 0 },
			{ key = "reasoning", label = f.t("tokens.reasoning"), color = "status-info", alpha = 0.45, value = t.reasoning or 0 },
		}
		local segments = {}
		local legend = {}
		local function legendRow(part: any): any
			return ui.row({ key = part.key, gap = 6, align = "center", help = part.help }, {
				ui.box({
					w = 8,
					h = 8,
					radius = 2,
					fill = part.color,
					opacity = part.alpha,
					border = if part.outline then "text-weaker" else nil,
				}),
				ui.text(part.label, { size = 11, color = "text-weak", grow = 1, shrink = true }),
				ui.text(f.compact(part.value), { size = 11, color = "text-strong", tabular = true }),
			})
		end
		for _, part in parts do
			table.insert(segments, ui.box({
				key = part.key,
				h = 8,
				grow = math.max(part.value, 0.0001),
				fill = part.color,
				opacity = part.alpha,
			}))
			table.insert(legend, legendRow(part))
		end
		table.insert(legend, legendRow({
			key = "cache",
			label = f.t("tokens.cache"),
			color = "surface-3",
			alpha = 1,
			outline = true,
			value = cache.read or 0,
			help = f.t("tokens.cacheHint"),
		}))
		return ui.col({ gap = 6 }, {
			ui.text(f.t("section.tokens"), { size = 11, weight = "semibold", color = "text-weak" }),
			ui.row({ w = "full", h = 8, radius = 4, clip = true, gap = 2 }, segments),
			ui.col({ gap = 3 }, legend),
		})
	end

	local function usageModels(data: any): any?
		if type(data.models) ~= "table" or #data.models == 0 then
			return nil
		end
		local groups: { [string]: any } = {}
		local order = {}
		for _, entry in data.models do
			local id = entry.model.id
			local group = groups[id]
			if not group then
				group = { id = id, providerID = entry.model.providerID, steps = 0, fresh = 0, cache = 0, tokens = 0, name = nil }
				groups[id] = group
				table.insert(order, id)
			end
			local t = entry.tokens or {}
			local cache = t.cache or {}
			group.steps += entry.steps or 0
			group.fresh += (t.input or 0) + (t.output or 0) + (t.reasoning or 0)
			group.cache += (cache.read or 0) + (cache.write or 0)
			-- Every token the provider processed, as report-model.ts's `processed()`: a cache read is
			-- billed usage too. Ranking by fresh tokens alone put a free stealth model that re-sends
			-- ~450 k-token contexts above the model that really handles the most traffic.
			group.tokens += (t.input or 0) + (t.output or 0) + (t.reasoning or 0) + (cache.read or 0) + (cache.write or 0)
			group.name = group.name or entry.model.name
		end
		-- Most processed tokens first, the row's own number: steps break a tie, then the id.
		table.sort(order, function(a, b)
			local left, right = groups[a], groups[b]
			if left.tokens ~= right.tokens then
				return left.tokens > right.tokens
			end
			if left.steps ~= right.steps then
				return left.steps > right.steps
			end
			return a < b
		end)
		local peak = math.max(1, groups[order[1]].tokens)
		local rows = {}
		for _, id in order do
			local group = groups[id]
			local name = group.name or usageModelName(group.providerID, id)
			table.insert(rows, ui.col({
				key = id,
				gap = 3,
				help = f.t("model.breakdown", { fresh = f.compact(group.fresh), cache = f.compact(group.cache) }),
			}, {
				ui.row({ w = "full", gap = 8, align = "center" }, {
					ui.text(name, { size = 12, color = "text-base", grow = 1, shrink = true, truncate = true }),
					ui.text(f.compact(group.tokens), { size = 11, color = "text-strong", tabular = true }),
				}),
				ui.row({ w = "full", h = 3, radius = 2, fill = "surface-3", clip = true }, {
					ui.box({ h = 3, grow = math.max(group.tokens / peak * 100, 0.0001), fill = "status-info" }),
					ui.box({ h = 3, grow = math.max(100 - group.tokens / peak * 100, 0.0001) }),
				}),
				ui.text(
					f.t("model.steps", { count = group.steps })
						.. (if group.cache > 0 then " · " .. f.t("model.cache", { value = f.compact(group.cache) }) else ""),
					{ size = 10, color = "text-weaker" }
				),
			}))
		end
		return ui.col({ gap = 8 }, {
			ui.text(f.t("section.models"), { size = 11, weight = "semibold", color = "text-weak" }),
			ui.col({ gap = 8 }, rows),
		})
	end

	local function usageTools(data: any): any?
		local tools = data.tools
		if type(tools) ~= "table" or tools.mode == "none" then
			return nil
		end
		local totals = tools.totals or {}
		local calls = totals.calls or 0
		if calls == 0 then
			return nil
		end
		local rate = if calls > 0 then (totals.succeeded or 0) / calls * 100 else 100
		local rows = {}
		if tools.mode == "detail" and type(tools.usage) == "table" then
			local list = {}
			for _, entry in tools.usage do
				table.insert(list, entry)
			end
			table.sort(list, function(a, b)
				return (a.calls or 0) > (b.calls or 0)
			end)
			local peak = math.max(1, (list[1] and list[1].calls) or 1)
			for index, entry in list do
				if index > 4 then
					break
				end
				table.insert(rows, ui.row({ key = entry.name, gap = 8, align = "center" }, {
					ui.text(entry.name, { size = 12, color = "text-base", mono = true, grow = 1, shrink = true, truncate = true }),
					ui.text(f.whole(entry.calls or 0), { size = 11, color = "text-weak", tabular = true }),
					ui.text(
						if (entry.failed or 0) > 0 then f.t("tools.failed", { count = entry.failed }) else "",
						{ size = 10, color = "status-danger" }
					),
				}))
			end
		end
		local children = {
			ui.text(f.t("section.tools"), { size = 11, weight = "semibold", color = "text-weak" }),
			ui.text(f.t("tools.calls", { calls = f.whole(calls), rate = f.decimal(rate, 1) }), { size = 11, color = "text-weaker" }),
		}
		for _, row in rows do
			table.insert(children, row)
		end
		return ui.col({ w = "full", gap = 6 }, children)
	end

	local function renderUsage(view: any, width: number): any
		local _ = usageChanged:Version() + clock:Version()
		usageWant()
		local ranges = { "today", "week", "month" }
		local tabs = {}
		for _, range in ranges do
			table.insert(tabs, ui.button({
				key = "gu-usage-" .. range,
				text = f.t("range." .. range),
				variant = if usage.range == range then "neutral" else "ghost",
				size = "small",
				pressed = usage.range == range,
				onPress = view:Handler(function()
					usagePick(range)
				end),
			}))
		end
		local head = ui.row({ w = "full", gap = 8, align = "center" }, {
			ui.text(f.t("section.usage"), { size = 12, weight = "semibold", color = "text-weak", grow = 1 }),
			ui.row({ gap = 2 }, tabs),
		})
		local data = usage.data
		if data == nil then
			return ui.col({ gap = 8 }, {
				head,
				ui.text(if usage.failed then f.t("stats.error") else f.t("usage.loading"), { size = 12, color = "text-weak" }),
			})
		end
		-- The year graph stands on its own: an empty range still shows it, as panel.tsx does.
		local heat = usageHeatmap(view, width)
		if (data.steps or 0) == 0 and (data.prompts or 0) == 0 and heat == nil then
			return ui.col({ gap = 8 }, { head, ui.text(f.t("stats.empty"), { size = 12, color = "text-weak" }) })
		end
		local t = data.tokens or {}
		local fresh = (t.input or 0) + (t.output or 0) + (t.reasoning or 0)
		local subagents = data.subagents or 0
		local tiles = ui.col({ gap = 10 }, {
			ui.row({ gap = 10 }, {
				usageTile(f.t("stat.prompts"), f.whole(data.prompts or 0)),
				usageTile(f.t("stat.steps"), f.whole(data.steps or 0)),
			}),
			ui.row({ gap = 10 }, {
				usageTile(f.t("stat.tokens"), f.compact(fresh)),
				usageTile(
					f.t("stat.sessions"),
					f.whole(data.sessions or 0),
					if subagents > 0 then f.t("stat.subagents", { count = subagents }) else nil
				),
			}),
		})
		local children = { head, tiles }
		if usage.range ~= "today" then
			local note = f.t("stat.days", { count = data.activeDays or 0 })
			if (data.streak or 0) > 1 then
				note ..= " · " .. f.t("stat.streak", { count = data.streak })
			end
			table.insert(children, ui.text(note, { size = 11, color = "text-weaker" }))
		end
		if heat then
			table.insert(children, heat)
		end
		table.insert(children, usageTokens(data))
		local models = usageModels(data)
		if models then
			table.insert(children, models)
		end
		local tools = usageTools(data)
		if tools then
			table.insert(children, tools)
		end
		return ui.col({ w = "full", gap = 14 }, children)
	end

	---------------------------------------------------------------------------------------------------------------
	-- The "Go usage" side panel (Desktop's UsagePanel): the Go windows with their pace, this session's statistics,
	-- and the way to the report. A tab in the session's side region, opened with Ctrl+Alt+U as before.

	local function panelSection(title: string, body: any): any
		return ui.col({ gap = 8 }, {
			ui.text(title, { size = 12, weight = "semibold", color = "text-weak" }),
			body,
		})
	end

	local function renderPanel(view: any, props: any): any
		local entry = limits.want(props.directory or routedDir(), Limits.SLOW)
		local _ = limits.changed:Version() + clock:Version()
		local now = system:Now()
		local updated = nil
		if entry.updatedAt then
			local ago = now - entry.updatedAt
			updated = if ago < 60_000 then f.t("updated.now") else f.t("updated", { ago = model.duration(ago) })
		end
		local workspace = entry.info and entry.info.workspace
		local usageURL = workspace and workspace.usageURL
		local workspaceLine = if workspace
			then ui.text(f.t("header.workspace", { name = workspace.name or workspace.id }), { size = 11, color = "text-weak", truncate = true })
			else nil
		local consoleButton = if usageURL
			then ui.iconButton({
				key = "gu-panel-console",
				icon = "outline-arrow-up-right",
				label = f.t("console"),
				help = f.t("console"),
				variant = "ghost",
				onPress = view:Handler(function()
					system:OpenExternal(usageURL)
				end),
			})
			else nil
		local children = {
			ui.row({ gap = 10, align = "center" }, {
				ui.icon("status", { color = "icon-base" }),
				ui.col({ gap = 1, grow = 1, shrink = true, minW = 0 }, {
					ui.text(f.t("panel.go"), { size = 14, weight = "semibold", color = "text-strong", truncate = true }),
					workspaceLine,
				}),
				consoleButton,
				ui.iconButton({
					key = "gu-panel-refresh",
					icon = "refresh",
					label = f.t("refresh"),
					help = f.t("refresh"),
					variant = "ghost",
					disabled = entry.loading,
					onPress = view:Handler(function()
						limits.refresh(props.directory or routedDir() or "")
					end),
				}),
			}),
			ui.divider(),
			panelSection(f.t("section.limits"), report.limitsView(entry, now, true)),
		}
		table.insert(children, ui.divider())
		table.insert(children, renderUsage(view, props.width))
		if props.sessionId then
			-- The statistics go in bare: the section's own heading is the card here, and a frame around them
			-- only squeezed the rows until the values fell off the panel.
			local sessionStats, turnTps = statsFor(props.sessionId)
			local _ = statsStore.changed:Version()
			table.insert(children, ui.divider())
			table.insert(
				children,
				panelSection(
					f.t("section.session"),
					if sessionStats then statsContent(sessionStats, turnTps, false) else ui.shimmer(f.t("stats.title"), ROW_LABEL)
				)
			)
		end
		table.insert(children, ui.divider())
		table.insert(children, ui.row({ gap = 8, wrap = true }, {
			ui.button({ key = "gu-panel-report", text = f.t("command.report"), variant = "neutral", size = "small", onPress = view:Handler(openReport) }),
			ui.button({
				key = "gu-panel-details",
				text = f.t("chip.details"),
				variant = "ghost",
				size = "small",
				onPress = view:Handler(function()
					commands:Run("usage.view")
				end),
			}),
		}))
		if updated then
			table.insert(children, ui.text(updated, { size = 11, color = "text-weaker" }))
		end
		-- The built-in panels' shape (sources/panel.luau): a full-height column holding one that grows
		-- into the pane and scrolls its content, so a long report scrolls instead of being clipped.
		return ui.col({ key = "gu-panel", w = "full", h = "full" }, {
			ui.col({ key = "gu-panel-scroll", w = "full", grow = 1, minH = 0, scrollY = true }, {
				ui.col({ w = "full", pad = 16, gap = 18 }, children),
			}),
		})
	end

	ctx:AddPanel({
		id = "usage",
		title = f.t("panel.go"),
		description = f.t("panel.description"),
		icon = "usage",
		-- The New tab card is the menu item below, so the panel's own launcher would list it twice.
		launcher = false,
		-- After Tasks (35), before Side chat (90) in the + / New tab list.
		order = 40,
		width = 420,
		mobile = { title = f.t("panel.go"), order = 46, kind = "drawer", icon = "usage" },
		render = renderPanel,
	})
	ctx:AddCommand({
		id = "open",
		title = f.t("command.open"),
		keywords = "opencode go usage limits quota panel uso limites cuota panel",
		bind = "mod+alt+u",
		requiresSession = true,
		run = function()
			layout:TogglePanel("usage")
		end,
	})

	-- Title and the open command's shortcut, as the app's own New tab cards. The panel description
	-- stays on the panel; a sentence on the card crowds out the shortcut.
	ctx:AddMenuItem({
		menu = "session.panel",
		id = "open",
		order = 40,
		title = f.t("panel.go"),
		icon = "usage",
		keybind = `{ctx.id}.open`,
		opened = function(sessionId: string)
			return layout:PanelState("usage", sessionId) ~= "closed"
		end,
		run = function()
			layout:OpenPanel("usage")
		end,
	})

end)
