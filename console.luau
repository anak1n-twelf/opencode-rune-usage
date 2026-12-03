--!strict
-- OpenCode Console usage export (https://opencode.ai/docs/console/api/usage-export/).
-- Ported from opencode-go-usage/src/console.ts and main.ts.
--
-- In OpenCode Desktop the key lived in Electron's main process, encrypted with safeStorage (DPAPI on Windows). Rune
-- has no keychain service, so this does what safeStorage did on Windows: the key is encrypted with DPAPI for the
-- current Windows user by a PowerShell child (the key travels over stdin, never in arguments), and only that
-- ciphertext is saved in the plugin's store. It is decrypted the same way just before each export call. On other
-- platforms nothing is stored, as Desktop refused to keep a key without a real keychain. The key is never logged.

local EXPORT_URL = "https://opencode.ai/console/api/v2/usage/export"
local CACHE_MS = 60_000

local M = {}
M.KEYS_DOCS = "https://opencode.ai/docs/console/api/usage-export/"

local PROTECT = "Add-Type -AssemblyName System.Security; $t=[Console]::In.ReadToEnd().Trim(); "
	.. "$b=[Text.Encoding]::UTF8.GetBytes($t); "
	.. "[Console]::Out.Write([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect($b,$null,'CurrentUser')))"
local UNPROTECT = "Add-Type -AssemblyName System.Security; $t=[Console]::In.ReadToEnd().Trim(); "
	.. "$b=[Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String($t),$null,'CurrentUser'); "
	.. "[Console]::Out.Write([Text.Encoding]::UTF8.GetString($b))"

-- Error codes the UI translates; the Console's own response text is never shown.
local function failure(status: number): string
	if status == 401 then
		return "unauthorized"
	elseif status == 403 then
		return "forbidden"
	elseif status == 429 then
		return "rate"
	elseif status == 503 then
		return "unavailable"
	elseif status == 400 then
		return "request"
	elseif status == 0 then
		return "network"
	end
	return "server"
end

-- Splits one CSV line, honouring quoted fields with embedded commas and doubled quotes.
local function splitLine(line: string): { string }
	local out = {}
	local field = {}
	local quoted = false
	local i = 1
	local n = #line
	while i <= n do
		local c = string.sub(line, i, i)
		if quoted then
			if c == '"' and string.sub(line, i + 1, i + 1) == '"' then
				table.insert(field, '"')
				i += 1
			elseif c == '"' then
				quoted = false
			else
				table.insert(field, c)
			end
		elseif c == '"' then
			quoted = true
		elseif c == "," then
			table.insert(out, table.concat(field))
			field = {}
		else
			table.insert(field, c)
		end
		i += 1
	end
	table.insert(out, table.concat(field))
	return out
end

export type Row = {
	day: string,
	userId: string,
	provider: string,
	model: string,
	requests: number,
	input: number,
	output: number,
	cacheRead: number,
	cacheWrite: number,
	cost: number,
}

-- Parses the export by its header names, so a column added later does not shift the others.
function M.parse(csv: string): { Row }
	local lines = {}
	for line in string.gmatch(csv, "[^\r\n]+") do
		if string.find(line, "%S") then
			table.insert(lines, line)
		end
	end
	if #lines == 0 then
		return {}
	end
	local columns: { [string]: number } = {}
	for index, name in splitLine(lines[1]) do
		columns[(string.gsub(name, "^%s*(.-)%s*$", "%1"))] = index
	end
	local function cell(cells: { string }, name: string): string
		local index = columns[name]
		return if index then (cells[index] or "") else ""
	end
	local function n(cells: { string }, name: string): number
		return tonumber(cell(cells, name)) or 0
	end
	local rows = {}
	for i = 2, #lines do
		local line = lines[i]
		local cells = if string.find(line, '"', 1, true) then splitLine(line) else string.split(line, ",")
		local provider = cell(cells, "provider")
		table.insert(rows, {
			day = cell(cells, "day"),
			userId = cell(cells, "user_id"),
			provider = if provider == "" then "opencode" else provider,
			model = cell(cells, "model"),
			requests = n(cells, "requests"),
			input = n(cells, "input_tokens"),
			output = n(cells, "output_tokens"),
			cacheRead = n(cells, "cache_read_tokens"),
			cacheWrite = n(cells, "cache_write_5m_tokens") + n(cells, "cache_write_1h_tokens"),
			-- micro-cents are exact integers: 100,000,000 per dollar.
			cost = if columns.cost_micro_cents then n(cells, "cost_micro_cents") / 100_000_000 else n(cells, "cost_usd"),
		})
	end
	return rows
end

local function emptyStats(from: number, to: number): any
	return {
		range = { from = from, to = to },
		sessions = 0,
		prompts = 0,
		steps = 0,
		tokens = { input = 0, output = 0, reasoning = 0, cache = { read = 0, write = 0 } },
		cost = 0,
		tools = { mode = "none" },
		activeDays = 0,
		streak = 0,
		models = {},
	}
end

local function addRow(stats: any, models: { [string]: any }, key: string, row: Row)
	local usage = models[key]
	if not usage then
		usage = {
			model = { id = row.model, providerID = row.provider },
			steps = 0,
			tokens = { input = 0, output = 0, reasoning = 0, cache = { read = 0, write = 0 } },
			cost = 0,
		}
		models[key] = usage
		table.insert(stats.models, usage)
	end
	usage.steps += row.requests
	usage.cost += row.cost
	usage.tokens.input += row.input
	usage.tokens.output += row.output
	usage.tokens.cache.read += row.cacheRead
	usage.tokens.cache.write += row.cacheWrite
	stats.steps += row.requests
	stats.prompts += row.requests
	stats.cost += row.cost
	stats.tokens.input += row.input
	stats.tokens.output += row.output
	stats.tokens.cache.read += row.cacheRead
	stats.tokens.cache.write += row.cacheWrite
end

local DAY = 86_400_000

-- UTC calendar days, oldest first, ending today: the export's own day buckets.
function M.utcDays(count: number, now: number): { { name: string, from: number } }
	local today = (now // DAY) * DAY
	local out = {}
	for offset = count - 1, 0, -1 do
		local from = today - offset * DAY
		table.insert(out, { name = os.date("!%Y-%m-%d", from // 1000) :: string, from = from })
	end
	return out
end

-- The export in the report's own shape: one stats object per UTC day and one for the whole range.
function M.toStats(rows: { Row }, count: number, now: number): any
	local days = M.utcDays(count, now)
	local index: { [string]: number } = {}
	local perDay = {}
	local dailyModels = {}
	for position, day in days do
		index[day.name] = position
		perDay[position] = emptyStats(day.from, math.min(day.from + DAY, now))
		dailyModels[position] = {}
	end
	local whole = emptyStats(days[1].from, now)
	local wholeModels = {}
	local active: { [string]: boolean } = {}
	local people: { [string]: boolean } = {}
	local peopleCount = 0
	for _, row in rows do
		local position = index[row.day]
		if position then
			if row.userId ~= "" and not people[row.userId] then
				people[row.userId] = true
				peopleCount += 1
			end
			local key = row.provider .. "\0" .. row.model
			addRow(perDay[position], dailyModels[position], key, row)
			addRow(whole, wholeModels, key, row)
			if row.requests > 0 then
				active[row.day] = true
			end
		end
	end
	local activeCount = 0
	for _ in active do
		activeCount += 1
	end
	local streak = 0
	for position = #days, 1, -1 do
		if not active[days[position].name] then
			break
		end
		streak += 1
	end
	whole.activeDays = activeCount
	whole.streak = streak
	whole.sessions = peopleCount
	local starts = {}
	for i, day in days do
		starts[i] = day.from
	end
	return { whole = whole, perDay = perDay, starts = starts }
end

-- The connection: DPAPI-encrypted key in the store, export calls with a one-minute cache.
function M.new(ctx: any)
	local store = ctx:GetService("Store")
	local process = ctx:GetService("Process")
	local http = ctx:GetService("Http")
	local system = ctx:GetService("System")
	local app = ctx:GetService("App")
	local saved = store:Value("console-key", "")
	local cache: { [string]: { at: number, result: any } } = {}
	local cacheVersion = saved:Version()
	local attempt = 0
	local self = {}

	function self.secure(): boolean
		return app.Platform == "windows"
	end

	function self.connected(): boolean
		return saved:Get() ~= ""
	end

	function self.version(): number
		return saved:Version()
	end

	local function powershell(script: string, input: string): string?
		local out = process:RunAsync({
			program = "powershell.exe",
			args = { "-NoProfile", "-NonInteractive", "-Command", script },
			stdin = input,
			timeout = 20,
		})
		if not out.ok or out.stdout == "" then
			return nil
		end
		return out.stdout
	end

	local function request(key: string, range: string): any
		local res = http:FetchAsync({
			url = EXPORT_URL .. "?range=" .. range,
			headers = { Authorization = "Bearer " .. key, Accept = "text/csv" },
			timeout = 20,
		})
		if not res.ok then
			return { ok = false, error = failure(res.status), status = res.status }
		end
		return { ok = true, csv = res.text, updatedAt = system:Now() }
	end

	-- Checks the key against the Console once, then keeps only its DPAPI ciphertext. Yields.
	function self.connect(input: string): any
		local key = string.gsub(input, "^%s*(.-)%s*$", "%1")
		if key == "" then
			return { ok = false, error = "empty" }
		end
		if not self.secure() then
			return { ok = false, error = "insecure" }
		end
		attempt += 1
		local mine, savedVersion = attempt, saved:Version()
		local result = request(key, "7d")
		if not result.ok then
			return result
		end
		local encrypted = powershell(PROTECT, key)
		if not encrypted then
			return { ok = false, error = "insecure" }
		end
		if mine ~= attempt or saved:Version() ~= savedVersion then
			return { ok = false, error = "disconnected" }
		end
		table.clear(cache)
		saved:Set(encrypted)
		cacheVersion = saved:Version()
		cache["7d"] = { at = system:Now(), result = result }
		return { ok = true }
	end

	function self.disconnect()
		attempt += 1
		table.clear(cache)
		saved:Set("")
	end

	-- The export for a range ("7d" | "30d" | "90d"), cached for a minute unless `refresh`. Yields.
	function self.export(range: string, refresh: boolean?): any
		local encrypted, version = saved:Get(), saved:Version()
		if cacheVersion ~= version then
			table.clear(cache)
			cacheVersion = version
		end
		if encrypted == "" then
			return { ok = false, error = "disconnected" }
		end
		local cached = cache[range]
		if not refresh and cached and system:Now() - cached.at < CACHE_MS then
			return cached.result
		end
		local key = powershell(UNPROTECT, encrypted)
		if not key then
			return { ok = false, error = "disconnected" }
		end
		local result = request(key, range)
		key = nil
		if saved:Version() ~= version then
			return { ok = false, error = "disconnected" }
		end
		if result.ok then
			cache[range] = { at = system:Now(), result = result }
		elseif result.error == "unauthorized" or result.error == "forbidden" then
			table.clear(cache)
		end
		return result
	end

	return self
end

return M
