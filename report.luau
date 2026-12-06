--!strict
-- The usage report, as a Settings page: totals and a per-provider chart over 24 hours to 90 days, tokens by type, a
-- model or day breakdown with list-price value, tool reliability, the Go limits with their pace, the Console export
-- and the display options. Ported from opencode-go-usage/src/report.tsx (and panel.tsx's window rows).

local ui = require("@opencode/ui")
local model = require("./model")
local rm = require("./reportmodel")
local chart = require("./chart")
local consoleLib = require("./console")
local Limits = require("./limits")

local DAY = 86_400_000
local SETTLED = 10 * 60_000

local H2 = table.freeze({ size = 13, weight = "semibold", color = "text-strong" })
local BODY = table.freeze({ size = 13, color = "text-base" })
local WEAK = table.freeze({ size = 12, color = "text-weak" })
local WEAKER = table.freeze({ size = 11, color = "text-weaker" })
local NUM = table.freeze({ size = 12, color = "text-base", tabular = true, textAlign = "end" })
local NUM_DIM = table.freeze({ size = 12, color = "text-weak", tabular = true, textAlign = "end" })
local CARD = table.freeze({ pad = 14, gap = 10, radius = 10, fill = "surface-1", border = "border-weak" })
-- Desktop's report sections are flat on the page: no card frames (report.tsx .gr-block has no fill
-- or border), only the callouts keep one.
local BLOCK = table.freeze({ gap = 10 })

-- Desktop's first series is its chart blue; `status-info` is the palette's bright blue (the
-- avatar blue resolves darker, and the theme's accent foreground isn't in Theme:Resolve at all).
local SERIES = { "status-info", "avatar-orange", "avatar-green" }
-- report.tsx's TypeBar: input, cache and write are the text colour at 78, 34 and 20 percent; output
-- is the series blue and reasoning the same blue at 55 percent.
local TYPE_COLORS = {
	input = { "text-strong", 0.78 },
	cache = { "text-strong", 0.34 },
	write = { "text-strong", 0.20 },
	output = { "status-info", 1.0 },
	reasoning = { "status-info", 0.55 },
}
local function typeFill(key: string): (string, number)
	local entry = TYPE_COLORS[key] or { "text-strong", 1.0 }
	return entry[1], entry[2]
end

local M = {}

function M.new(ctx: any, deps: any)
	local f = deps.fmt
	local limits = deps.limits
	local display = deps.display
	local bottomPrefs = deps.bottom
	local server = ctx:GetService("Server")
	local sessions = ctx:GetService("Sessions")
	local system = ctx:GetService("System")
	local images = ctx:GetService("Images")
	local theme = ctx:GetService("Theme")
	-- A fresh id per plugin instance: a hot reload restarts the half while the view's memo cache keeps
	-- entries whose image handles the old half released, and an unchanged version would show a blank chart.
	local instance = system:RandomId()
	local commands = ctx:GetService("Commands")
	local con = consoleLib.new(ctx)
	local changed = ctx:CreateSignal()
	local keyEditor = ctx:CreateEditor("")
	local disposed = false
	ctx.Disposing:Connect(function()
		disposed = true
	end)

	local state = {
		range = "month",
		source = nil :: string?, -- nil: Console when connected, else this computer
		view = "tokens", -- tokens | cost | limits
		breakdown = "model",
		-- This computer's report.
		localReport = nil :: any,
		localKey = "",
		localLoading = false,
		localFailed = false,
		localGen = 0,
		-- The Console export, per range.
		consoleReports = {} :: { [string]: any },
		consoleLoading = false,
		consoleError = nil :: string?,
		consoleKey = "",
		connecting = false,
		-- The drawn chart, and the bucket the pointer is over (Desktop's crosshair).
		chartImage = nil :: any,
		chartTicks = {} :: { number },
		chartTop = 1,
		hover = nil :: number?,
	}
	local bucketCache: { [string]: any } = {}
	-- Colour follows the provider, never its rank: each keeps the slot it first got for the window's life.
	local slots: { [string]: number } = {}
	local slotCount = 0
	local function colorFor(key: string): string
		if key == "other" then
			return "text-weaker"
		end
		if not slots[key] then
			slots[key] = slotCount % #SERIES + 1
			slotCount += 1
		end
		return SERIES[slots[key]]
	end

	local function source(): string
		return state.source or (if con.connected() then "console" else "local")
	end

	local function directory(): string?
		local routed = sessions:Routed()
		return routed and routed.directory or nil
	end

	local function exportRange(): string?
		if source() ~= "console" then
			return nil
		end
		return if state.range == "week" then "7d" elseif state.range == "month" then "30d" elseif state.range == "quarter" then "90d" else nil
	end

	local function stats(from: number, to: number, tools: string): any
		local path = string.format("/api/experimental/session/stats?from=%d&to=%d&tools=%s", from, to, tools)
		local res = server:RequestAsync("GET", path)
		if res.ok and type(res.json) == "table" and type(res.json.data) == "table" then
			return res.json.data
		end
		return nil
	end

	-- Reads this computer's report: the whole range once and each bucket, six at a time. Yields.
	local function loadLocal(range: string, key: string)
		state.localLoading = true
		state.localFailed = false
		state.localGen += 1
		local gen = state.localGen
		changed:Fire()
		local now = system:Now()
		local list = rm.buckets(range, now)
		local perDay = {}
		local whole = nil
		local pending = 1
		local workers = math.min(6, #list)
		local nextIndex = 0
		task.spawn(function()
			whole = stats(list[1].from, now, "detail")
			pending -= 1
		end)
		pending += workers
		for _ = 1, workers do
			task.spawn(function()
				while not disposed and gen == state.localGen do
					nextIndex += 1
					local index = nextIndex
					if index > #list then
						break
					end
					local bucket = list[index]
					local cacheKey = `{bucket.from}:{bucket.to}`
					local value = bucketCache[cacheKey]
					if not value then
						value = stats(bucket.from, bucket.to, "none")
						if value and bucket.to < now - SETTLED then
							bucketCache[cacheKey] = value
						end
					end
					perDay[index] = value or false
				end
				pending -= 1
			end)
		end
		-- The workers share no signal with the page, so poll their count on the frame clock.
		while pending > 0 and not disposed do
			task.wait(0.1)
		end
		if disposed or gen ~= state.localGen then
			return
		end
		state.localLoading = false
		if not whole then
			state.localFailed = true
		else
			local starts = {}
			for i, b in list do
				starts[i] = b.from
			end
			state.localReport = { whole = whole, perDay = perDay, starts = starts, range = range, count = #list }
		end
		state.localKey = key
		changed:Fire()
	end

	-- Reads the Console export for a range. Yields.
	local function loadConsole(range: string, refresh: boolean)
		state.consoleLoading = true
		state.consoleError = nil
		changed:Fire()
		local result = con.export(range, refresh)
		state.consoleLoading = false
		if disposed then
			return
		end
		if not result.ok or type(result.csv) ~= "string" then
			state.consoleError = result.error or "server"
			if result.error == "disconnected" or result.error == "unauthorized" or result.error == "forbidden" then
				table.clear(state.consoleReports)
			end
		else
			local count = if range == "7d" then 7 elseif range == "30d" then 30 else 90
			local report = consoleLib.toStats(consoleLib.parse(result.csv), count, result.updatedAt or system:Now())
			report.count = count
			report.range = range
			state.consoleReports[range] = report
		end
		changed:Fire()
	end

	local function refresh()
		local dir = directory()
		task.spawn(limits.refresh, dir or "")
		if source() == "console" then
			local range = exportRange()
			if range and con.connected() then
				task.spawn(loadConsole, range, true)
			end
			return
		end
		table.clear(bucketCache)
		state.localKey = ""
		changed:Fire()
	end

	-- Called from a render: schedules what the current choices need, never yields.
	local function ensure()
		if source() == "local" then
			local list = rm.buckets(state.range, system:Now())
			local key = state.range .. ":" .. tostring(list[1].from)
			if key ~= state.localKey and not state.localLoading then
				state.localLoading = true
				task.defer(function()
					state.localLoading = false
					loadLocal(state.range, key)
				end)
			end
		else
			local range = exportRange()
			local key = (range or "") .. ":" .. tostring(con.version())
			if range and con.connected() and key ~= state.consoleKey and not state.consoleLoading then
				state.consoleKey = key
				state.consoleLoading = true
				task.defer(function()
					state.consoleLoading = false
					loadConsole(range, false)
				end)
			end
		end
	end

	-- Names and list prices, from the server's model and provider lists (cached reads, safe in a render).
	local function catalog(): ({ any }, { any })
		local dir = directory()
		local q = if dir then "?location%5Bdirectory%5D=" .. server:EncodeUri(dir) else ""
		local models = server:Resource("/api/model" .. q, 1)
		local providers = server:Resource("/api/provider" .. q, 1)
		local m = if models.json and type(models.json.data) == "table" then models.json.data else {}
		local p = if providers.json and type(providers.json.data) == "table" then providers.json.data else {}
		return m, p
	end

	-- A segmented control drawn with the app's buttons, since `ui.segmented` is icon-only.
	local function segmented(view: any, key: string, current: string, options: { { value: string, label: string } }, pick: (string) -> ()): any
		local buttons = {}
		for _, o in options do
			table.insert(buttons, ui.button({
				key = key .. ":" .. o.value,
				text = o.label,
				size = "small",
				variant = if o.value == current then "neutral" else "ghost-muted",
				onPress = view:Handler(function()
					pick(o.value)
					changed:Fire()
				end),
			}))
		end
		return ui.row({ key = key, gap = 2, pad = 2, radius = 8, fill = "surface-2" }, buttons)
	end

	local function bar(percent: number, color: string, marker: number?): any
		local p = math.clamp(percent, 0, 100)
		local children = {
			ui.row({ w = "full", h = 6, radius = 3, fill = "surface-3", clip = true }, {
				ui.box({ h = 6, grow = math.max(p, 0.0001), fill = color }),
				ui.box({ h = 6, grow = math.max(100 - p, 0.0001) }),
			}),
		}
		if marker and marker > 0 and marker < 100 then
			table.insert(children, ui.row({ pin = { left = 0, right = 0, top = 0 }, w = "full", h = 6 }, {
				ui.box({ h = 6, grow = marker }),
				ui.box({ w = 2, h = 6, fill = "text-strong", help = f.t("pace.marker", { percent = math.floor(marker + 0.5) }) }),
				ui.box({ h = 6, grow = 100 - marker }),
			}))
		end
		return ui.box({ w = "full", h = 6 }, children)
	end

	local function windowRow(w: any, now: number): any
		local left = w.resetsAt - now
		local resets = if left < 60_000 then f.t("resets.soon") else f.t("resets.in", { duration = model.duration(left) })
		local rows = {
			ui.row({ justify = "between" }, {
				ui.text(f.t("window." .. w.key), BODY, { weight = "medium" }),
				ui.text(if w.limited then f.t("pace.limited") else f.t("left", { percent = math.floor(w.left + 0.5) }), NUM),
			}),
			bar(w.used, model.levelColor(w.level), if w.limited then nil else w.elapsed),
			ui.row({ justify = "between" }, {
				ui.text(f.t("pace." .. w.pace), WEAK, { help = f.t("pace." .. w.pace .. ".hint") }),
				ui.text(resets, WEAK, { help = f.t("resets.at", { date = ctx:GetService("I18n"):Date(w.resetsAt, "monthDayTime") }) }),
			}),
		}
		if w.runsOutAt then
			table.insert(rows, ui.text(f.t("runs.out", { duration = model.duration(w.runsOutAt - now) }), WEAK, { color = "status-warning" }))
		end
		return ui.col({ key = w.key, gap = 6 }, rows)
	end

	local function bannerView(windows: { any }, now: number): any
		-- Desktop's banner: the tightest window, when it is limited or close (`panel.tsx` banner).
		local top = model.tightest(windows)
		if not top or (not top.limited and top.level < 1) then
			return nil
		end
		local danger = top.limited
		local body = if danger
			then f.t("banner.limited.body", { duration = model.duration(top.resetsAt - now) })
			else if top.runsOutAt
				then f.t("banner.close.body", { percent = math.floor(top.used + 0.5), duration = model.duration(top.runsOutAt - now) })
				else f.t("banner.close.reset", { percent = math.floor(top.used + 0.5), duration = model.duration(top.resetsAt - now) })
		return ui.row({
			key = "gu-banner",
			gap = 10,
			pad = 10,
			radius = 8,
			align = "start",
			fill = if danger then "status-danger-bg" else "status-warning-bg",
			border = if danger then "status-danger" else "status-warning",
		}, {
			ui.icon(if danger then "circle-ban-sign" else "warning", { size = 16, color = if danger then "status-danger" else "status-warning" }),
			ui.col({ gap = 2, grow = 1, shrink = true, minW = 0 }, {
				ui.text(f.t(if danger then "banner.limited" else "banner.close", { window = f.t("window." .. top.key .. ".adj") }), { size = 12, weight = "semibold", color = "text-strong", wrap = true }),
				ui.text(body, { size = 11.5, color = "text-weak", wrap = true }),
			}),
		})
	end

	local function banner(entry: any, now: number): any
		return bannerView(model.viewWindows(entry.info, now), now)
	end

	local function limitsView(entry: any, now: number, plain: boolean?): any
		local windows = model.viewWindows(entry.info, now)
		local children = {}
		local bannerNode = bannerView(windows, now)
		if bannerNode then
			table.insert(children, bannerNode)
		end
		if #windows == 0 then
			table.insert(children, ui.text(if entry.info == nil and entry.error == nil then f.t("loading") else f.t("none.body"), WEAK, { wrap = true }))
		else
			local rows = {}
			for _, w in windows do
				table.insert(rows, windowRow(w, now))
			end
			-- The side panel shows the windows bare on its surface, as Desktop's panel does; the report keeps the card.
			table.insert(children, if plain then ui.col({ w = "full", gap = 18 }, rows) else ui.col(CARD, { gap = 16 }, rows))
		end
		-- Console budgets (`info.budgets`): the same rows Desktop's panel and report show.
		local budgets = entry.info and entry.info.budgets
		if type(budgets) == "table" and #budgets > 0 then
			local rows = {}
			for index, b in budgets do
				local used = if (b.limit or 0) > 0 then math.clamp((b.spent or 0) / b.limit * 100, 0, 100) else 0
				local label
				if b.coverage == "all" then
					label = table.concat(b.vendors or {}, ", ")
				else
					local names = {}
					for _, m in (b.models or {}) do
						table.insert(names, m.name or m.modelID or "")
					end
					label = table.concat(names, ", ")
				end
				if label == "" then
					label = "—"
				end
				local level = if used >= 90 then 2 elseif used >= 75 then 1 else 0
				table.insert(rows, ui.col({ key = "gu-budget-" .. tostring(index), gap = 6 }, {
					ui.row({ justify = "between", gap = 12 }, {
						ui.text(label, BODY, { truncate = true, grow = 1, shrink = true, minW = 0 }),
						ui.text(f.t("budget.spent", { spent = f.money(b.spent or 0), limit = f.money(b.limit or 0) }), NUM),
					}),
					bar(used, model.levelColor(level), nil),
					ui.row({ justify = "between" }, {
						ui.box({}),
						ui.text(f.t("resets.in", { duration = model.duration((b.resetsAt or now) - now) }), WEAK),
					}),
				}))
			end
			table.insert(children, ui.text(f.t("section.budgets"), H2))
			table.insert(children, if plain then ui.col({ w = "full", gap = 16 }, rows) else ui.col(CARD, { gap = 14 }, rows))
		end
		return ui.col({ gap = 12 }, children)
	end

	local function connectCard(view: any): any
		local children = {
			ui.text(f.t("console.title"), H2),
			ui.text(f.t("console.body"), WEAK, { wrap = true }),
			ui.text("1. " .. f.t("console.step1"), WEAK, { wrap = true }),
			ui.text("2. " .. f.t("console.step2"), WEAK, { wrap = true }),
		}
		if not con.secure() then
			table.insert(children, ui.text(f.t("console.error.insecure"), WEAK, { color = "status-danger", wrap = true }))
		end
		local function submit()
			if state.connecting then
				return
			end
			state.connecting = true
			state.consoleError = nil
			changed:Fire()
			local result = con.connect(keyEditor:Text())
			state.connecting = false
			if result.ok then
				keyEditor:SetText("")
				state.source = "console"
			else
				state.consoleError = result.error or "server"
			end
			changed:Fire()
		end
		table.insert(children, ui.row({ gap = 8, align = "center" }, {
			ui.field({
				key = "gu-console-key",
				editor = keyEditor,
				secure = true,
				placeholder = "oc_sk_…",
				label = f.t("console.key"),
				invalid = state.consoleError ~= nil,
				disabled = state.connecting or not con.secure(),
				grow = 1,
				onSubmit = view:Handler(submit),
			}),
			ui.button({
				key = "gu-console-connect",
				text = f.t("console.connect"),
				variant = "contrast",
				loading = state.connecting,
				disabled = not con.secure(),
				onPress = view:Handler(submit),
			}),
		}))
		if state.consoleError then
			table.insert(children, ui.text(f.t("console.error." .. state.consoleError), WEAK, { color = "status-danger", wrap = true }))
		end
		table.insert(children, ui.row({ gap = 6, align = "center" }, {
			ui.icon("lock", { color = "icon-weak" }),
			ui.text(f.t("console.privacy"), WEAKER, { wrap = true, shrink = true }),
		}))
		table.insert(children, ui.button({
			key = "gu-console-docs",
			text = f.t("console.docs"),
			variant = "ghost",
			size = "small",
			onPress = view:Handler(function()
				system:OpenExternal(consoleLib.KEYS_DOCS)
			end),
		}))
		return ui.col(CARD, { key = "gu-connect" }, children)
	end

	local function chartBlock(view: any, report: any, series: { any }, metric: string, format: (number) -> string, labelOf: (number) -> string, providerName: (string) -> string): any
		local count = report.count or #report.starts
		local themeKey = tostring(theme:IsDark()) .. ":" .. tostring(theme:Current().id or "")
		-- The colour each series resolved to is part of the chart image's identity: a new theme or a
		-- different series order must draw again.
		local colorKey = {}
		for _, s in series do
			table.insert(colorKey, colorFor(s.key))
		end
		local version = `{instance}:{state.localGen}:{source()}:{report.range}:{metric}:{themeKey}:{count}:{table.concat(colorKey, ",")}:{tostring(report)}`
		local image = view:Memo("gu-chart-image", version, function()
			local data = {}
			for _, s in series do
				table.insert(data, { key = s.key, color = theme:Resolve(colorFor(s.key)), values = s.values })
			end
			local svg, ticks, top = chart.svg(data, count, theme:Resolve("border-base"))
			if state.chartImage then
				images:Release(state.chartImage)
			end
			state.chartImage = images:FromSvg(svg)
			state.chartTicks = ticks
			state.chartTop = top
			return ui.image({ image = state.chartImage, w = "full", h = chart.HEIGHT, fit = "fill", label = f.t("report.total") })
		end)
		-- Axis labels, top to bottom.
		local tickLabels = {}
		for i = #state.chartTicks, 1, -1 do
			table.insert(tickLabels, ui.text(format(state.chartTicks[i]), WEAKER, { textAlign = "end" }))
		end
		-- Nearest sample, as Desktop's chartIndex: the pointer owns the day whose point is closest,
		-- so the first and last days take a half-gap and the rest a full one. Equal columns used
		-- to select a day while the mark was drawn on another, and the point drifted off the cursor.
		-- Leaving a day clears it only if it is still the one showing: the leave of the day just
		-- left arrives after the enter of the next, and used to blank the mark under the pointer.
		local hovers = view:Memo("gu-chart-hover", version, function()
			local cols = {}
			for index = 1, count do
				local grow = if count <= 1 then 1 elseif index == 1 or index == count then 0.5 else 1
				table.insert(cols, ui.box({
					key = tostring(index),
					grow = grow,
					h = "full",
					cursor = "crosshair",
					onHover = view:Handler(function(ev)
						if ev.entered then
							if state.hover ~= index then
								state.hover = index
								changed:Fire()
							end
						elseif state.hover == index then
							state.hover = nil
							changed:Fire()
						end
					end),
				}))
			end
			return ui.row({ pin = { left = 0, right = 0, top = 0, bottom = 0 } }, cols)
		end)
		local overlay = {}
		local hover = state.hover
		if hover and hover >= 1 and hover <= count then
			-- Same split as the hit cells above: sample index sits at (index - 1) / (count - 1).
			local leftGrow = if count <= 1 then 1 else math.max(hover - 1, 0.0001)
			local rightGrow = if count <= 1 then 1 else math.max(count - hover, 0.0001)
			local dashes = {}
			local y = 0
			local drawn = true
			while y < chart.HEIGHT do
				local span = math.min(3, chart.HEIGHT - y)
				if drawn then
					table.insert(dashes, ui.box({ key = "d" .. y, w = 1, h = span, fill = "text-strong", opacity = 0.35 }))
				else
					table.insert(dashes, ui.box({ key = "g" .. y, w = 1, h = span }))
				end
				y += span
				drawn = not drawn
			end
			local marker = {
				ui.col({ pin = { left = 0, top = 0 }, w = 1 }, dashes),
			}
			local plotH = chart.HEIGHT - chart.PAD_TOP - chart.PAD_BOTTOM
			local top = if state.chartTop > 0 then state.chartTop else 1
			for _, s in series do
				local py = chart.PAD_TOP + plotH - ((s.values[hover] or 0) / top) * plotH
				table.insert(marker, ui.box({
					pin = { left = -5.5, top = py - 6 },
					w = 12,
					h = 12,
					radius = 6,
					fill = "background",
					center = true,
				}, {
					ui.box({ w = 8, h = 8, radius = 4, fill = colorFor(s.key) }),
				}))
			end
			table.insert(overlay, ui.row({ pin = { left = 0, right = 0, top = 0, bottom = 0 } }, {
				ui.box({ grow = leftGrow }),
				ui.box({ w = 1, h = "full" }, marker),
				ui.box({ grow = rightGrow }),
			}))
			local lines = { ui.text(labelOf(hover), { size = 11, weight = "medium", color = "text-strong" }) }
			for _, s in series do
				local v = s.values[hover] or 0
				table.insert(lines, ui.row({ gap = 6, align = "center" }, {
					ui.box({ w = 6, h = 6, radius = 3, fill = colorFor(s.key) }),
					ui.text(providerName(s.key), { size = 11, color = "text-weak", grow = 1, shrink = true, truncate = true }),
					ui.text(format(v), { size = 11, color = "text-strong", tabular = true }),
				}))
			end
			table.insert(overlay, ui.col({
				pin = { left = 8, top = 8 },
				w = 176,
				pad = 8,
				gap = 3,
				radius = 8,
				fill = "surface-2",
				border = "border-weak",
				shadow = "floating",
			}, lines))
		end
		local plot: { any } = { image :: any, hovers :: any }
		for _, node in overlay do
			table.insert(plot, node)
		end
		local axis = {}
		if count > 0 then
			local picks = { 1, math.floor((count - 1) / 2) + 1, count }
			for _, index in picks do
				table.insert(axis, ui.text(string.upper(labelOf(index)), WEAKER))
			end
		end
		return ui.col({ w = "full", gap = 6 }, {
			ui.row({ w = "full", gap = 8, h = chart.HEIGHT }, {
				ui.col({ w = 52, h = chart.HEIGHT, justify = "between", py = 1, align = "end" }, tickLabels),
				ui.box({ grow = 1, h = chart.HEIGHT }, plot),
			}),
			ui.row({ w = "full", justify = "between", pl = 60 }, axis),
		})
	end

	local function tableRow(key: string, rank: string, name: any, cells: { any }): any
		local row = { ui.text(rank, WEAKER, { w = 24 }), ui.box({ grow = 1, shrink = true, minW = 0 }, { name }) }
		local widths = { 90, 64, 72 }
		for i, cell in cells do
			table.insert(row, ui.box({ w = widths[i] or 72, align = "end" }, { cell }))
		end
		return ui.row({ key = key, gap = 10, align = "center", py = 6 }, row)
	end

	local function shareBar(share: number, color: string): any
		local p = math.clamp(share, 2, 100)
		return ui.row({ w = "full", h = 3, radius = 2, clip = true }, {
			ui.box({ h = 3, grow = p, fill = color }),
			ui.box({ h = 3, grow = 100 - p + 0.0001 }),
		})
	end

	local function render(view: any, _props: any): any
		local now = system:Now()
		ensure()
		local dir = directory()
		local entry = limits.want(dir, Limits.FAST)
		local src = source()
		local consoleConnected = con.connected()
		-- The export counts whole UTC days: no past-24-hours view.
		if src == "console" and state.range == "day" then
			state.range = "week"
		end
		local models, providers = catalog()
		local function pricing(providerID: string, id: string)
			return rm.priceOf(models, providerID, id)
		end
		local valuation = rm.valuation(src, pricing)
		local function modelName(providerID: string, id: string): string
			for _, m in models do
				if m.providerID == providerID and m.id == id then
					return m.name or id
				end
			end
			return id
		end
		local function providerName(id: string): string
			if id == "other" then
				return f.t("report.other")
			elseif id == rm.OPENCODE then
				return f.t("provider.opencode")
			end
			for _, p in providers do
				if p.id == id then
					return p.name or id
				end
			end
			return id
		end

		local metric = if state.view == "cost" then "cost" else "tokens"
		-- Desktop's report writes compact units in capitals (1.51B, 82.1M); its panel keeps them lower case.
		local function compactUpper(value: number): string
			local text = f.compact(value)
			local head, unit = string.match(text, "^(.-)([kmbt])$")
			return if head then head .. string.upper(unit) else text
		end
		local format = if metric == "cost" then f.money else compactUpper
		local report = if src == "console"
			then (if consoleConnected then state.consoleReports[exportRange() or ""] else nil)
			else state.localReport
		local loading = if src == "console" then state.consoleLoading else state.localLoading

		-- Header controls.
		local rangeOptions = {}
		for _, r in (if src == "console" then { "week", "month", "quarter" } else { "day", "week", "month", "quarter" }) do
			table.insert(rangeOptions, { value = r, label = f.t("report.range." .. r) })
		end
		local controlRow = {
			segmented(view, "gu-source", src, {
				{ value = "local", label = f.t("report.source.local") },
				{ value = "console", label = f.t("report.source.console") },
			}, function(v)
				state.source = v
			end),
			segmented(view, "gu-range", state.range, rangeOptions, function(v)
				state.range = v
			end),
			segmented(view, "gu-view", state.view, {
				{ value = "cost", label = f.t("report.view.cost") },
				{ value = "tokens", label = f.t("report.view.tokens") },
				{ value = "limits", label = f.t("report.view.limits") },
			}, function(v)
				state.view = v
			end),
			ui.iconButton({
				key = "gu-refresh",
				icon = "refresh",
				label = f.t("refresh"),
				help = f.t("refresh"),
				disabled = loading,
				onPress = view:Handler(refresh),
			}),
		}
		-- The bar ends with the open-in-Console arrow, as Desktop's does (`gr-bar`).
		local usageURL = entry.info and entry.info.workspace and entry.info.workspace.usageURL
		if type(usageURL) == "string" then
			table.insert(controlRow, ui.iconButton({
				key = "gu-open-console-bar",
				icon = "outline-arrow-up-right",
				label = f.t("console"),
				help = f.t("console"),
				onPress = view:Handler(function()
					system:OpenExternal(usageURL)
				end),
			}))
		end
		local controls = ui.row({ gap = 8, wrap = true, align = "center" }, controlRow)

		local body = {}
		-- Desktop's breadcrumb under the description (`report.tsx` header): Usage / OpenCode Go / workspace.
		local workspace = entry.info and entry.info.workspace
		local crumbs = {
			ui.text(f.t("report.title"), WEAK),
			ui.text("/", WEAKER),
			ui.text(f.t("report.breadcrumb.provider"), BODY, { weight = "medium" }),
		}
		if workspace then
			table.insert(crumbs, ui.text("/", WEAKER))
			table.insert(crumbs, ui.text(workspace.name or workspace.id, WEAK, { truncate = true }))
		end
		table.insert(body, ui.row({ w = "full", gap = 6, align = "center" }, crumbs))
		table.insert(body, controls)
		-- Desktop's filter bar ends in a hairline (`styles.css .gr-bar` border-bottom).
		table.insert(body, ui.divider())

		if state.view == "limits" then
			table.insert(body, limitsView(entry, now))
		else
			local bannerNode = banner(entry, now)
			if bannerNode then
				table.insert(body, bannerNode)
			end
			if src == "console" and not consoleConnected then
				table.insert(body, connectCard(view))
			end
			if src == "console" and consoleConnected and state.consoleError then
				table.insert(body, ui.col(CARD, { fill = "status-danger-bg", border = "status-danger" }, {
					ui.text(f.t("console.failed"), H2),
					ui.text(f.t("console.error." .. state.consoleError), WEAK, { wrap = true }),
				}))
			end
			if src == "console" and consoleConnected and not report and state.consoleLoading then
				table.insert(body, ui.shimmer(f.t("console.loading"), WEAK))
			end
			if src == "local" and state.localFailed then
				table.insert(body, ui.text(f.t("stats.error"), WEAK))
			elseif report then
				local whole = report.whole
				local sum = rm.totals(whole, valuation)
				local count = report.count or #report.starts
				local series = rm.providerSeries(report.perDay, count, metric, valuation)
				-- The provider a model row wears: its series colour, or the neutral "other" slot.
				local charted: { [string]: boolean } = {}
				for _, s in series do
					charted[s.key] = true
				end
				local hourly = src == "local" and report.range == "day"
				local i18n = ctx:GetService("I18n")
				local function labelOf(index: number): string
					local from = report.starts[index]
					if not from then
						return ""
					end
					if hourly then
						return i18n:Date(from, "time")
					end
					-- Console buckets are UTC days: noon UTC names the same calendar day in any zone within 12 h.
					return i18n:Date(if src == "console" then from + DAY / 2 else from, "monthDay")
				end

				local sub = if src == "console"
					then f.t("report.requests", { count = whole.steps or 0 }) .. " · " .. f.t("report.people", { count = whole.sessions or 0 })
					else f.t("report.sessions", { count = whole.sessions or 0 }) .. " · " .. f.t("report.prompts", { count = whole.prompts or 0 })
				local chartTitle = if src == "console" and metric == "cost"
					then f.t("report.chart.charged.daily")
					else f.t("report.chart." .. metric .. "." .. (if hourly then "hourly" else "daily"))
				-- The legend only names the chart's series: provider totals, shares and values are
				-- already in the headline and the Totals.
				local legend = {}
				for _, s in series do
					table.insert(legend, ui.row({ key = s.key, gap = 6, align = "center" }, {
						ui.box({ w = 8, h = 8, radius = 4, fill = colorFor(s.key) }),
						ui.text(providerName(s.key), WEAK),
					}))
				end
				table.insert(body, ui.col(BLOCK, { opacity = if loading then 0.6 else 1 }, {
					ui.metric({ value = if metric == "cost" then sum.value else sum.processed, text = format(if metric == "cost" then sum.value else sum.processed), size = 46, weight = "semibold", color = "text-strong" }),
					ui.text(sub, WEAK, { wrap = true }),
				}))
				table.insert(body, ui.col(BLOCK, { w = "full", opacity = if loading then 0.6 else 1 }, {
					ui.row({ w = "full", justify = "between", gap = 24, wrap = true, align = "center" }, {
						ui.text(chartTitle, H2),
						ui.row({ gap = 14, wrap = true }, legend),
					}),
					chartBlock(view, report, series, metric, format, labelOf, providerName),
				}))

				-- Totals.
				local function tile(label: string, value: string, hint: string?): any
					return ui.col(BLOCK, { key = label, w = 170, gap = 4, help = hint }, {
						ui.text(label, WEAK),
						ui.text(value, H2, { size = 20, tabular = true }),
					})
				end
				table.insert(body, ui.divider())
				table.insert(body, ui.text(f.t("report.totals"), H2))
				-- Token counts stay compact in both views. `format` is currency while Cost is selected,
				-- and feeding it a token total prints billions of dollars (report.tsx uses compact here).
				local totalTiles = {
					tile(f.t("report.processed"), compactUpper(sum.processed)),
					tile(f.t("report.cached"), compactUpper(sum.cachedInput)),
					tile(f.t("report.uncached"), compactUpper(sum.uncachedInput)),
					tile(f.t("report.output"), compactUpper(sum.output + sum.reasoning)),
					tile(
						f.t(if src == "console" then "report.charged" else "report.value"),
						f.money(sum.value),
						f.t(if src == "console" then "report.charged.hint" else "report.value.hint")
					),
					tile(f.t("report.savings"), f.money(sum.savings), f.t("report.savings.hint")),
				}
				local totalHitRate = rm.cacheHitRate(sum.cachedInput, sum.uncachedInput, sum.cacheWrite)
				if totalHitRate ~= nil then
					table.insert(totalTiles, tile(f.t("report.cacheHitRate"), f.percent(totalHitRate), f.t("report.cacheHitRate.hint")))
				end
				table.insert(body, ui.row({ gap = 10, wrap = true }, totalTiles))

				-- Tokens by type.
				local parts = {
					{ key = "input", value = sum.uncachedInput },
					{ key = "cache", value = sum.cachedInput },
					{ key = "write", value = sum.cacheWrite },
					{ key = "output", value = sum.output },
					{ key = "reasoning", value = sum.reasoning },
				}
				local total = 0
				for _, p in parts do
					total += p.value
				end
				local segs, legend = {}, {}
				for _, p in parts do
					if p.value > 0 then
						local fill, alpha = typeFill(p.key)
						table.insert(segs, ui.box({ key = p.key, h = 10, grow = p.value / math.max(1, total) * 1000, fill = fill, opacity = alpha, help = f.t("report.type." .. p.key) .. ": " .. f.compact(p.value) }))
						table.insert(legend, ui.row({ key = p.key, gap = 6, align = "center" }, {
							ui.box({ w = 8, h = 8, radius = 2, fill = fill, opacity = alpha }),
							ui.text(f.t("report.type." .. p.key), WEAK),
							ui.text(compactUpper(p.value), BODY, { weight = "medium", tabular = true }),
						}))
					end
				end
				table.insert(body, ui.divider())
				table.insert(body, ui.text(f.t("report.types"), H2))
				table.insert(body, ui.col({ gap = 8 }, {
					ui.row({ h = 10, maxW = 640, radius = 5, clip = true, gap = 2 }, segs),
					ui.row({ gap = 18, wrap = true }, legend),
				}))

				-- Breakdown: by model or by bucket.
				local rows = {}
				local byModel = state.breakdown == "model"
				local nameHeader = if byModel then "report.col.model" elseif state.range == "day" then "report.col.hour" else "report.col.day"
				table.insert(rows, tableRow("head", "#", ui.text(f.t(nameHeader), WEAKER), {
					ui.text(f.t("report.col.value"), WEAKER, { textAlign = "end" }),
					ui.text(f.t("report.col.share"), WEAKER, { textAlign = "end" }),
					ui.text(f.t("report.col.tokens"), WEAKER, { textAlign = "end" }),
				}))
				if byModel then
					local list = rm.modelRows(whole, valuation)
					table.sort(list, function(a, b)
						if metric == "cost" and a.value ~= b.value then
							return a.value > b.value
						end
						return rm.processed(a.tokens) > rm.processed(b.tokens)
					end)
					for index, row in list do
						local tokens = rm.processed(row.tokens)
						local share = if sum.processed > 0 then tokens / sum.processed * 100 else 0
						local family = row.providerIDs[1] or ""
						local providerNames = {}
						for _, id in row.providerIDs do
							table.insert(providerNames, providerName(id))
						end
						local detail = table.concat(providerNames, " · ")
						local rowHitRate = rm.cacheHitRate(row.tokens.cache.read, row.tokens.input, row.tokens.cache.write)
						if rowHitRate ~= nil then
							detail ..= "  ·  " .. f.t("model.cacheHit", { rate = f.percent(rowHitRate) })
						end
						if #row.variants > 0 then
							local parts2 = {}
							for _, v in row.variants do
								table.insert(parts2, string.upper(string.sub(v.name, 1, 1)) .. string.sub(v.name, 2) .. " " .. f.whole(v.steps))
							end
							detail ..= "  ·  " .. f.t("model.variants", { list = table.concat(parts2, " · ") })
						end
						local valueText = if not row.priced
							then f.t("report.unpriced")
							elseif row.free then f.t(if src == "console" then "report.included" else "report.free")
							else f.money(row.value)
						table.insert(rows, tableRow(row.id, tostring(index), ui.col({ gap = 3 }, {
							ui.text(modelName(row.providerID, row.id), BODY, { truncate = true }),
							ui.text(detail, WEAKER, { truncate = true }),
							shareBar(share, colorFor(if charted[family] then family else "other")),
						}), {
							ui.text(valueText, if not row.priced or row.free then NUM_DIM else NUM),
							ui.text(f.percent(share), NUM_DIM),
							ui.text(f.compact(tokens), NUM_DIM),
						}))
					end
				else
					local dayRows = {}
					for index = 1, count do
						local bucket = report.perDay[index]
						if type(bucket) == "table" then
							local tokens, value = 0, 0
							for _, usage in (if type(bucket.models) == "table" then bucket.models else {}) do
								tokens += rm.processed(usage.tokens)
								value += rm.measure(usage, "cost", valuation)
							end
							if tokens > 0 then
								table.insert(dayRows, 1, { index = index, tokens = tokens, value = value })
							end
						end
					end
					for rank, row in dayRows do
						local share = if sum.processed > 0 then row.tokens / sum.processed * 100 else 0
						table.insert(rows, tableRow(tostring(row.index), tostring(rank), ui.col({ gap = 3 }, {
							ui.text(labelOf(row.index), BODY),
							shareBar(share, SERIES[1]),
						}), {
							ui.text(f.money(row.value), NUM),
							ui.text(f.percent(share), NUM_DIM),
							ui.text(f.compact(row.tokens), NUM_DIM),
						}))
					end
				end
				if #rows == 1 then
					table.insert(rows, ui.text(f.t("stats.empty"), WEAK, { py = 8 }))
				end
				table.insert(body, ui.divider())
				table.insert(body, ui.row({ justify = "between", align = "center" }, {
					ui.text(f.t("report.breakdown"), H2),
					segmented(view, "gu-breakdown", state.breakdown, {
						{ value = "model", label = f.t("report.by.model") },
						{ value = "day", label = f.t(if state.range == "day" then "report.by.hour" else "report.by.day") },
					}, function(v)
						state.breakdown = v
					end),
				}))
				table.insert(body, ui.col(BLOCK, { gap = 0 }, rows))

				-- Tools (this computer only: the export has none).
				local tools = whole.tools
				if type(tools) == "table" and tools.mode ~= "none" and type(tools.totals) == "table" then
					local totals = tools.totals
					local calls = totals.calls or 0
					local rate = if calls > 0 then f.decimal((totals.succeeded or 0) / calls * 100, 1) else "100"
					local toolRows = {
						tableRow("head", "", ui.text(f.t("report.col.tool"), WEAKER), {
							ui.text(f.t("report.col.calls"), WEAKER, { textAlign = "end" }),
							ui.text(f.t("report.col.success"), WEAKER, { textAlign = "end" }),
							ui.text(f.t("report.col.failed"), WEAKER, { textAlign = "end" }),
						}),
					}
					local usage = if tools.mode == "detail" and type(tools.usage) == "table" then table.clone(tools.usage) else {}
					table.sort(usage, function(a, b)
						return (a.calls or 0) > (b.calls or 0)
					end)
					local top = math.max(1, usage[1] and usage[1].calls or 1)
					for _, tool in usage do
						local c = tool.calls or 0
						local p50 = tool.durationP50
						local p50Text = if type(p50) == "number" then (if p50 >= 1000 then f.decimal(p50 / 1000, 1) .. "s" else tostring(math.floor(p50 + 0.5)) .. "ms") else "—"
						table.insert(toolRows, tableRow(tostring(tool.name), "", ui.col({ gap = 3 }, {
							ui.row({ gap = 8 }, {
								ui.text(tostring(tool.name), BODY, { mono = true, truncate = true, grow = 1 }),
								ui.text(p50Text, WEAKER, { help = f.t("report.col.p50") }),
							}),
							shareBar(c / top * 100, SERIES[1]),
						}), {
							ui.text(f.whole(c), NUM),
							ui.text(if c > 0 then f.decimal((tool.succeeded or 0) / c * 100, 1) .. "%" else "—", NUM_DIM),
							ui.text(f.whole(tool.failed or 0), if (tool.failed or 0) > 0 then { size = 12, color = "status-danger", tabular = true, textAlign = "end" } else NUM_DIM),
						}))
					end
					table.insert(body, ui.divider())
					table.insert(body, ui.row({ justify = "between", align = "center" }, {
						ui.text(f.t("section.tools"), H2),
						ui.text(f.t("tools.calls", { calls = f.whole(calls), rate = rate }), WEAK),
					}))
					table.insert(body, ui.col(BLOCK, { gap = 0 }, toolRows))
				end

				-- Note.
				local note = f.t(if src == "console" then "report.note.console" else "report.note")
				note ..= " " .. f.t("stat.days", { count = whole.activeDays or 0 })
				if (whole.streak or 0) > 1 then
					note ..= " · " .. f.t("stat.streak", { count = whole.streak })
				end
				table.insert(body, ui.text(note, WEAKER, { wrap = true }))
				if src == "console" then
					table.insert(body, ui.row({}, {
						ui.button({
							key = "gu-console-disconnect",
							text = f.t("console.disconnect"),
							variant = "ghost",
							size = "small",
							onPress = view:Handler(function()
								con.disconnect()
								table.clear(state.consoleReports)
								state.consoleKey = ""
								changed:Fire()
							end),
						}),
					}))
				end
			elseif loading then
				table.insert(body, ui.shimmer(f.t("console.loading"), WEAK))
			end

			-- The limits strip: one line per window, a press opens the limits view.
			local windows = model.viewWindows(entry.info, now)
			if #windows > 0 then
				local parts = {}
				for _, w in windows do
					table.insert(parts, ui.row({ key = w.key, gap = 6, align = "center" }, {
						ui.text(f.t("window." .. w.key), WEAK),
						ui.text(if w.limited then f.t("pace.limited") else f.t("used", { percent = math.floor(w.used + 0.5) }), BODY, { weight = "medium", color = if w.level >= 2 then "status-danger" elseif w.level == 1 then "status-warning" else "text-base" }),
						ui.text(f.t("resets.in", { duration = model.duration(w.resetsAt - now) }), WEAKER),
					}))
				end
				table.insert(body, ui.divider())
				table.insert(body, ui.row({
					key = "gu-limits-strip",
					gap = 18,
					wrap = true,
					pad = 10,
					radius = 8,
					fill = "surface-1",
					hover = "surface-hover",
					role = "button",
					label = f.t("report.view.limits"),
					onPress = view:Handler(function()
						state.view = "limits"
						changed:Fire()
					end),
				}, parts))
			end
		end

		-- Display options: what the header chip and the bottom strip show.
		local prefs = display:Get()
		local bottom = bottomPrefs:Get()
		local function setDisplay(patch: { [string]: any })
			local next = table.clone(prefs)
			for k, v in patch do
				next[k] = v
			end
			display:Set(next)
		end
		local usedOrLeft = {
			{ value = "used", label = f.t("display.used") },
			{ value = "remaining", label = f.t("display.remaining") },
		}
		table.insert(body, ui.settingsList({ key = "gu-display-chip", title = f.t("display.chip") }, {
			ui.settingsRow({ id = "display", title = f.t("display.chipShows"), description = f.t("display.chipShows.description") }, ui.select({
				key = "gu-chip-shows",
				value = prefs.chip,
				options = usedOrLeft,
				onChange = view:Handler(function(ev)
					setDisplay({ chip = ev.value })
				end),
			})),
			ui.settingsRow({ id = "number", title = f.t("display.number"), description = f.t("display.number.description") }, ui.select({
				key = "gu-chip-number",
				value = prefs.number or "monthly",
				options = {
					{ value = "monthly", label = f.t("display.number.monthly") },
					{ value = "short", label = f.t("display.number.short") },
				},
				onChange = view:Handler(function(ev)
					setDisplay({ number = ev.value })
				end),
			})),
		}))
		-- The sidebar quota rows exist only where the host draws that block (fork sidebar.footer,
		-- or the 1.13 bottom strip). Official 1.15 has neither, so it shows only the Usage dialog.
		local quotaRows: { any } = {}
		if deps.showBottom then
			table.insert(quotaRows, ui.settingsRow({ id = "quota", title = f.t("sidebar.showQuota"), description = f.t("display.showQuota.description") }, ui.switch({
				key = "gu-show-quota",
				checked = bottom.showQuota ~= false,
				label = f.t("sidebar.showQuota"),
				onChange = view:Handler(function(ev)
					bottomPrefs:Set({ showQuota = ev.checked == true })
				end),
			})))
			table.insert(quotaRows, ui.settingsRow({ id = "quota-shows", title = f.t("display.sidebarShows"), description = f.t("display.sidebarShows.description") }, ui.select({
				key = "gu-sidebar-shows",
				value = prefs.sidebar,
				options = usedOrLeft,
				disabled = bottom.showQuota == false,
				onChange = view:Handler(function(ev)
					setDisplay({ sidebar = ev.value })
				end),
			})))
		end
		table.insert(quotaRows, ui.settingsRow({ id = "details", title = f.t("display.details"), description = f.t("display.details.description") }, ui.button({
			key = "gu-open-builtin",
			text = f.t("chip.details"),
			size = "small",
			onPress = view:Handler(function()
				commands:Run("usage.view")
			end),
		})))
		table.insert(body, ui.settingsList({
			key = "gu-display-bottom",
			title = if deps.showBottom then f.t("display.sidebar") else f.t("section.limits"),
		}, quotaRows))

		-- Read the signals so the page redraws as they fire.
		local _ = changed:Version() + limits.changed:Version() + display:Version() + bottomPrefs:Version()
		return ui.col({ gap = 14, pb = 24 }, body)
	end

	local function renderActions(view: any): any
		local entry = limits.peek(directory())
		local url = entry.info and entry.info.workspace and entry.info.workspace.usageURL
		if type(url) ~= "string" then
			return nil
		end
		return ui.button({
			key = "gu-open-console",
			text = f.t("console"),
			icon = "outline-arrow-up-right",
			variant = "ghost",
			size = "small",
			onPress = view:Handler(function()
				system:OpenExternal(url)
			end),
		})
	end

	return { render = render, renderActions = renderActions, changed = changed, refresh = refresh, limitsView = limitsView, banner = banner }
end

return M
