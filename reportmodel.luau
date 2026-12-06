--!strict
-- The usage report's arithmetic: time buckets, per-provider series, list-price value and cache savings, and the
-- chart's geometry. Ported from opencode-go-usage/src/report-model.ts.

local M = {}

local HOUR = 3_600_000
local DAY = 24 * HOUR

-- Local midnight of the day holding `ms`.
local function localMidnight(ms: number): number
	local t = os.date("*t", ms // 1000) :: any
	return os.time({ year = t.year, month = t.month, day = t.day, hour = 0, min = 0, sec = 0 }) * 1000
end
M.localMidnight = localMidnight

export type Bucket = { from: number, to: number }

-- Hourly buckets for the past 24 hours; local-midnight days for the rest, the last one ending now.
function M.buckets(range: string, now: number): { Bucket }
	local list = {}
	if range == "day" then
		local hour = (now // HOUR) * HOUR
		for index = 23, 0, -1 do
			local from = hour - index * HOUR
			table.insert(list, { from = from, to = if index == 0 then now else from + HOUR })
		end
		return list
	end
	local days = if range == "week" then 7 elseif range == "month" then 30 else 90
	local today = localMidnight(now)
	for index = days - 1, 0, -1 do
		-- Noon of each day, floored to its midnight, so a DST change never skips or doubles a day.
		local from = localMidnight(today - index * DAY + 12 * HOUR)
		local to = localMidnight(from + DAY + 12 * HOUR)
		table.insert(list, { from = from, to = math.min(to, now) })
	end
	return list
end

-- Every token the provider processed: fresh input, output, reasoning and cache traffic.
function M.processed(tokens: any): number
	if type(tokens) ~= "table" then
		return 0
	end
	local cache = if type(tokens.cache) == "table" then tokens.cache else {}
	return (tokens.input or 0) + (tokens.output or 0) + (tokens.reasoning or 0) + (cache.read or 0) + (cache.write or 0)
end

export type Price = { input: number, output: number, cacheRead: number, cacheWrite: number }

-- The model's list price per million tokens (its base tier), or nil.
function M.priceOf(models: { any }, providerID: string, id: string): Price?
	local found = nil
	for _, m in models do
		if m.providerID == providerID and m.id == id then
			found = m
			break
		end
	end
	if not found then
		-- A Console export names Go models under its own provider id; fall back to the model id alone.
		for _, m in models do
			if m.id == id then
				found = m
				break
			end
		end
	end
	if not found or type(found.cost) ~= "table" then
		return nil
	end
	local cost = nil
	for _, tier in found.cost do
		if type(tier) == "table" and tier.tier == nil then
			cost = tier
			break
		end
	end
	cost = cost or found.cost[1]
	if type(cost) ~= "table" then
		return nil
	end
	local cache = if type(cost.cache) == "table" then cost.cache else {}
	return { input = cost.input or 0, output = cost.output or 0, cacheRead = cache.read or 0, cacheWrite = cache.write or 0 }
end

local function listValue(tokens: any, price: Price?): number
	if not price then
		return 0
	end
	return (
		(tokens.input or 0) * price.input
		+ ((tokens.output or 0) + (tokens.reasoning or 0)) * price.output
		+ (tokens.cache.read or 0) * price.cacheRead
		+ (tokens.cache.write or 0) * price.cacheWrite
	) / 1_000_000
end

local function cacheSavings(tokens: any, price: Price?): number
	if not price then
		return 0
	end
	return (tokens.cache.read or 0) * math.max(0, price.input - price.cacheRead) / 1_000_000
end

export type Valuation = {
	value: (usage: any) -> number,
	savings: (usage: any) -> number,
	priced: (usage: any) -> boolean,
	free: (usage: any) -> boolean,
}

-- Local stats are valued at list price; a Console export carries what was actually charged.
function M.valuation(kind: string, pricing: (string, string) -> Price?): Valuation
	local function price(usage: any): Price?
		return pricing(usage.model.providerID, usage.model.id)
	end
	if kind == "console" then
		return {
			value = function(usage)
				return usage.cost or 0
			end,
			savings = function(usage)
				return cacheSavings(usage.tokens, price(usage))
			end,
			priced = function()
				return true
			end,
			free = function(usage)
				return (usage.cost or 0) == 0
			end,
		}
	end
	return {
		value = function(usage)
			return listValue(usage.tokens, price(usage))
		end,
		savings = function(usage)
			return cacheSavings(usage.tokens, price(usage))
		end,
		priced = function(usage)
			return price(usage) ~= nil
		end,
		free = function(usage)
			local p = price(usage)
			return p ~= nil and p.input == 0 and p.output == 0
		end,
	}
end

-- Zen (`opencode`) and Go (`opencode-go`) count as one provider.
M.OPENCODE = "opencode"
function M.providerKey(providerID: string): string
	return if providerID == "opencode-go" then M.OPENCODE else providerID
end

function M.measure(usage: any, metric: string, valuation: Valuation): number
	return if metric == "tokens" then M.processed(usage.tokens) else valuation.value(usage)
end

export type Series = { key: string, values: { number }, total: number }

-- One series per provider across the buckets, largest first; past `max` providers the rest fold into "other".
function M.providerSeries(stats: { any }, count: number, metric: string, valuation: Valuation, max: number?): { Series }
	local limit = max or 3
	local byProvider: { [string]: { number } } = {}
	for index = 1, count do
		local bucket = stats[index]
		if type(bucket) == "table" and type(bucket.models) == "table" then
			for _, usage in bucket.models do
				local key = M.providerKey(usage.model.providerID)
				local values = byProvider[key]
				if not values then
					values = table.create(count, 0)
					byProvider[key] = values
				end
				values[index] += M.measure(usage, metric, valuation)
			end
		end
	end
	local all = {}
	for key, values in byProvider do
		local total = 0
		for _, v in values do
			total += v
		end
		table.insert(all, { key = key, values = values, total = total })
	end
	table.sort(all, function(a, b)
		return a.total > b.total
	end)
	if #all <= limit + 1 then
		return all
	end
	local kept = {}
	local other = table.create(count, 0)
	local otherTotal = 0
	for i, series in all do
		if i <= limit then
			table.insert(kept, series)
		else
			for j, v in series.values do
				other[j] += v
				otherTotal += v
			end
		end
	end
	table.insert(kept, { key = "other", values = other, total = otherTotal })
	return kept
end

-- One model's usage, whichever providers and variants it ran through, with its value.
function M.modelRows(stats: any, valuation: Valuation): { any }
	local groups: { [string]: { any } } = {}
	local order = {}
	for _, usage in (if type(stats) == "table" and type(stats.models) == "table" then stats.models else {}) do
		local id = usage.model.id
		if not groups[id] then
			groups[id] = {}
			table.insert(order, id)
		end
		table.insert(groups[id], usage)
	end
	local rows = {}
	for _, id in order do
		local usages = groups[id]
		local tokens = { input = 0, output = 0, reasoning = 0, cache = { read = 0, write = 0 } }
		local byProvider: { [string]: number } = {}
		local byRaw: { [string]: number } = {}
		local byVariant: { [string]: number } = {}
		local steps, cost, value = 0, 0, 0
		local priced, free = false, true
		for _, usage in usages do
			local t = usage.tokens
			tokens.input += t.input or 0
			tokens.output += t.output or 0
			tokens.reasoning += t.reasoning or 0
			tokens.cache.read += t.cache.read or 0
			tokens.cache.write += t.cache.write or 0
			steps += usage.steps or 0
			cost += usage.cost or 0
			value += valuation.value(usage)
			priced = priced or valuation.priced(usage)
			free = free and valuation.free(usage)
			local family = M.providerKey(usage.model.providerID)
			byProvider[family] = (byProvider[family] or 0) + M.processed(t)
			byRaw[usage.model.providerID] = (byRaw[usage.model.providerID] or 0) + M.processed(t)
			local variant = usage.model.variant or "default"
			byVariant[variant] = (byVariant[variant] or 0) + (usage.steps or 0)
		end
		local function sortedKeys(map: { [string]: number }): { string }
			local keys = {}
			for k in map do
				table.insert(keys, k)
			end
			table.sort(keys, function(a, b)
				return map[a] > map[b]
			end)
			return keys
		end
		local variants = {}
		local variantKeys = sortedKeys(byVariant)
		if #variantKeys > 1 then
			for _, name in variantKeys do
				table.insert(variants, { name = name, steps = byVariant[name] })
			end
		end
		table.insert(rows, {
			id = id,
			providerID = sortedKeys(byRaw)[1] or "",
			providerIDs = sortedKeys(byProvider),
			variants = variants,
			tokens = tokens,
			steps = steps,
			cost = cost,
			value = value,
			priced = priced,
			free = free,
		})
	end
	return rows
end

function M.totals(stats: any, valuation: Valuation): any
	local sum = { processed = 0, cachedInput = 0, uncachedInput = 0, output = 0, reasoning = 0, cacheWrite = 0, value = 0, savings = 0 }
	for _, usage in (if type(stats) == "table" and type(stats.models) == "table" then stats.models else {}) do
		local t = usage.tokens
		sum.processed += M.processed(t)
		sum.cachedInput += t.cache.read or 0
		sum.uncachedInput += t.input or 0
		sum.output += t.output or 0
		sum.reasoning += t.reasoning or 0
		sum.cacheWrite += t.cache.write or 0
		sum.value += valuation.value(usage)
		sum.savings += valuation.savings(usage)
	end
	return sum
end

-- Prompt cache hit rate as a percentage (0–100), or nil when no cache traffic was reported.
function M.cacheHitRate(cached: number?, uncached: number?, write: number?): number?
	local c = cached or 0
	local w = write or 0
	if c <= 0 and w <= 0 then
		return nil
	end
	local denom = c + (uncached or 0) + w
	if denom <= 0 then
		return nil
	end
	return c / denom * 100
end

local function fmt(n: number): string
	return string.format("%.2f", n)
end

-- A smooth SVG path with monotone cubic interpolation (Fritsch-Carlson): no overshoot below zero.
function M.monotonePath(points: { { number } }): string
	local n = #points
	if n == 0 then
		return ""
	end
	if n == 1 then
		return `M{fmt(points[1][1])},{fmt(points[1][2])}`
	end
	local dx, slope = {}, {}
	for i = 1, n - 1 do
		dx[i] = points[i + 1][1] - points[i][1]
		slope[i] = (points[i + 1][2] - points[i][2]) / (if dx[i] ~= 0 then dx[i] else 1)
	end
	local tangent = { slope[1] }
	for i = 2, n - 1 do
		local a, b = slope[i - 1], slope[i]
		if a * b <= 0 then
			tangent[i] = 0
		else
			local w1 = 2 * dx[i] + dx[i - 1]
			local w2 = dx[i] + 2 * dx[i - 1]
			tangent[i] = (w1 + w2) / (w1 / a + w2 / b)
		end
	end
	tangent[n] = slope[n - 1]
	local parts = { `M{fmt(points[1][1])},{fmt(points[1][2])}` }
	for i = 1, n - 1 do
		local x0, y0 = points[i][1], points[i][2]
		local x1, y1 = points[i + 1][1], points[i + 1][2]
		local h = dx[i] / 3
		table.insert(parts, `C{fmt(x0 + h)},{fmt(y0 + tangent[i] * h)},{fmt(x1 - h)},{fmt(y1 - tangent[i + 1] * h)},{fmt(x1)},{fmt(y1)}`)
	end
	return table.concat(parts)
end

-- A "nice" axis maximum and its ticks: 1, 2, 2.5 or 5 times a power of ten, in `count` steps.
function M.niceTicks(max: number, count: number?): (number, { number })
	local steps = count or 3
	if max <= 0 then
		return 1, { 0, 1 }
	end
	local raw = max / steps
	local power = 10 ^ math.floor(math.log10(raw))
	local step = 10 * power
	for _, m in { 1, 2, 2.5, 5, 10 } do
		if m * power >= raw then
			step = m * power
			break
		end
	end
	local top = step * math.ceil(max / step)
	local ticks = {}
	local value = 0
	while value <= top + step / 2 do
		table.insert(ticks, value)
		value += step
	end
	return top, ticks
end

return M
