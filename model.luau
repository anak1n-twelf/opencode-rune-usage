--!strict
-- The OpenCode Go windows as the chip, the bottom strip and the report read them.
-- Ported from opencode-go-usage/src/model.ts.

local M = {}

M.WINDOWS = { "rolling", "weekly", "monthly" }

local HOUR = 3_600_000
local DAY = 24 * HOUR

local function clamp(value: number, lo: number?, hi: number?): number
	return math.min(hi or 100, math.max(lo or 0, value))
end
M.clamp = clamp

-- Days in a UTC month (month 1..12; month 0 wraps to December of the previous year).
local function daysInMonth(year: number, month: number): number
	if month < 1 then
		year -= 1
		month += 12
	end
	local lengths = { 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31 }
	if month == 2 and ((year % 4 == 0 and year % 100 ~= 0) or year % 400 == 0) then
		return 29
	end
	return lengths[month]
end

-- Days since the Unix epoch for a proleptic Gregorian date (Howard Hinnant's days_from_civil).
local function daysFromCivil(y: number, m: number, d: number): number
	if m <= 2 then
		y -= 1
	end
	local era = (if y >= 0 then y else y - 399) // 400
	local yoe = y - era * 400
	local mp = (m + 9) % 12
	local doy = (153 * mp + 2) // 5 + d - 1
	local doe = yoe * 365 + yoe // 4 - yoe // 100 + doy
	return era * 146097 + doe - 719468
end
M.daysFromCivil = daysFromCivil

-- When a window started: 5 hours or 7 days before its reset, one calendar month (UTC, clamped to the shorter
-- month's last day) for the monthly one.
function M.windowStart(key: string, resetsAt: number): number
	if key == "rolling" then
		return resetsAt - 5 * HOUR
	end
	if key == "weekly" then
		return resetsAt - 7 * DAY
	end
	local t = os.date("!*t", math.floor(resetsAt / 1000)) :: any
	local year, month = t.year, t.month - 1
	if month < 1 then
		year -= 1
		month += 12
	end
	local day = math.min(t.day, daysInMonth(year, month))
	local msOfDay = resetsAt % DAY
	return daysFromCivil(year, month, day) * DAY + msOfDay
end

export type WindowView = {
	key: string,
	used: number,
	left: number,
	elapsed: number,
	limited: boolean,
	resetsAt: number,
	pace: string,
	runsOutAt: number?,
	level: number,
}

-- One window with T3 Code's pace reading: usage compared with how much of the window has passed.
function M.viewWindow(key: string, meter: any, now: number): WindowView
	local used = clamp(tonumber(meter.percent) or 0)
	local resetsAt = tonumber(meter.resetsAt) or now
	local limited = meter.limited == true
	local start = M.windowStart(key, resetsAt)
	local length = math.max(1, resetsAt - start)
	local elapsed = clamp((now - start) / length * 100)
	local delta = used - elapsed
	local pace = if limited then "limited" elseif used < 1 then "idle" elseif delta > 10 then "ahead" elseif delta < -10 then "under" else "even"
	-- Projecting from the first sliver of a window is noise, so only project past 10% elapsed and 20% used.
	local runsOutAt: number? = nil
	if not limited and used >= 20 and used < 100 and elapsed >= 10 then
		local perMs = used / math.max(1, now - start)
		local at = now + (100 - used) / perMs
		if at < resetsAt then
			runsOutAt = at
		end
	end
	local level = if limited or used >= 90 then 2 elseif used >= 75 or (runsOutAt ~= nil and used >= 50) then 1 else 0
	return {
		key = key,
		used = used,
		left = 100 - used,
		elapsed = elapsed,
		limited = limited,
		resetsAt = resetsAt,
		pace = pace,
		runsOutAt = runsOutAt,
		level = level,
	}
end

function M.viewWindows(info: any, now: number): { WindowView }
	local go = info and info.go
	if type(go) ~= "table" then
		return {}
	end
	local out = {}
	for _, key in M.WINDOWS do
		if type(go[key]) == "table" then
			table.insert(out, M.viewWindow(key, go[key], now))
		end
	end
	return out
end

-- The window that binds first: a limited one, else the fullest, else the one that runs out soonest.
function M.tightest(windows: { WindowView }): WindowView?
	local list = table.clone(windows)
	table.sort(list, function(a, b)
		if a.limited ~= b.limited then
			return a.limited
		end
		if a.level ~= b.level then
			return a.level > b.level
		end
		if a.used ~= b.used then
			return a.used > b.used
		end
		return (a.runsOutAt or math.huge) < (b.runsOutAt or math.huge)
	end)
	return list[1]
end

-- The percentage a window shows in `mode` ("used" | "remaining"). A limited window is all used.
function M.shownPercent(view: WindowView, mode: string): number
	if view.limited then
		return if mode == "used" then 100 else 0
	end
	return clamp(if mode == "used" then view.used else view.left)
end

-- Tone from what is used, whatever it shows: watch from 70%, critical from 90% or limited.
function M.usedTone(view: WindowView): string?
	if view.limited or view.used >= 90 then
		return "danger"
	end
	return if view.used >= 70 then "warning" else nil
end

-- The header chip's two readings: the tighter of 5-hour and weekly, and the monthly one.
function M.chipReadings(windows: { WindowView }): (WindowView?, WindowView?)
	local short = {}
	local month: WindowView? = nil
	for _, w in windows do
		if w.key == "monthly" then
			month = w
		else
			table.insert(short, w)
		end
	end
	return M.tightest(short), month
end

-- "3h 12m", "2d 4h", "45m", "<1m".
function M.duration(ms: number): string
	if ms < 60_000 then
		return "<1m"
	end
	local minutes = math.floor(ms / 60_000 + 0.5)
	local days = minutes // 1440
	local hours = (minutes % 1440) // 60
	local mins = minutes % 60
	if days > 0 then
		return if hours > 0 then `{days}d {hours}h` else `{days}d`
	end
	if hours > 0 then
		return if mins > 0 then `{hours}h {mins}m` else `{hours}h`
	end
	return `{mins}m`
end

function M.levelColor(level: number): string
	return if level >= 2 then "status-danger" elseif level == 1 then "status-warning" else "icon-base"
end

return M
