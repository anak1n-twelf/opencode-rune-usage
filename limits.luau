--!strict
-- One shared Go limits reading per workspace folder, so the header chip, the bottom strip and the report agree and
-- the account is asked once. Ported from opencode-go-usage/src/store.ts.
--
-- Renders call `want(dir, interval)`: it never yields, it only records that something on screen shows the reading.
-- One background loop refreshes readings that were wanted recently and are older than their interval. Renders run
-- only while shown and our signal re-runs them after each refresh, so polling stops by itself once nothing shows it.

local SLOW = 120 -- seconds: the header chip and the bottom strip
local FAST = 30 -- seconds: the open report

export type Entry = {
	info: any?,
	error: string?,
	status: number?,
	loading: boolean,
	updatedAt: number?,
	wantedAt: number,
	-- The last time a fast reader (the open report) wanted it.
	fastAt: number,
}

local Limits = {}
Limits.SLOW = SLOW
Limits.FAST = FAST

function Limits.new(ctx: any)
	local server = ctx:GetService("Server")
	local system = ctx:GetService("System")
	local changed = ctx:CreateSignal()
	local entries: { [string]: Entry } = {}
	local disposed = false

	local self = {}
	self.changed = changed

	local function entryFor(dir: string): Entry
		local e = entries[dir]
		if not e then
			e = { loading = false, wantedAt = 0, fastAt = 0 }
			entries[dir] = e
		end
		return e
	end

	-- Reads the limits now. Yields: call it from a handler or a task.
	function self.refresh(dir: string)
		local e = entryFor(dir)
		if e.loading or disposed then
			return
		end
		e.loading = true
		local path = "/api/experimental/usage/limits"
		if dir ~= "" then
			path ..= "?location%5Bdirectory%5D=" .. server:EncodeUri(dir)
		end
		local ok, res = pcall(server.RequestAsync, server, "GET", path)
		e.loading = false
		if disposed then
			return
		end
		if ok and res.ok and type(res.json) == "table" then
			e.info = res.json.data
			e.error = nil
			e.status = res.status
			e.updatedAt = system:Now()
		else
			e.error = if ok then (res.error or tostring(res.status)) else "request"
			e.status = if ok then res.status else 0
			-- Keep the last good reading; a failure is retried on the next tick.
			e.updatedAt = e.updatedAt or system:Now()
		end
		changed:Fire()
	end

	-- What a render shows. Records the want and schedules a first read; never yields.
	function self.want(dir: string?, interval: number?): Entry
		local key = dir or ""
		local e = entryFor(key)
		e.wantedAt = system:Now()
		if (interval or SLOW) <= FAST then
			e.fastAt = e.wantedAt
		end
		if e.updatedAt == nil and not e.loading and not disposed then
			-- Mark it loading now so a burst of renders schedules one read.
			e.loading = true
			task.defer(function()
				e.loading = false
				self.refresh(key)
			end)
		end
		return e
	end

	function self.peek(dir: string?): Entry
		return entryFor(dir or "")
	end

	task.spawn(function()
		while not disposed do
			task.wait(10)
			if disposed then
				break
			end
			local now = system:Now()
			for dir, e in entries do
				-- A fast reader that has not drawn for a while has gone: back to the calm interval.
				local interval = if now - e.fastAt < FAST * 3000 then FAST else SLOW
				local recent = now - e.wantedAt < SLOW * 2000
				local stale = e.updatedAt == nil or now - e.updatedAt >= interval * 1000
				if recent and stale and not e.loading then
					self.refresh(dir)
				end
			end
		end
	end)

	ctx.Disposing:Connect(function()
		disposed = true
	end)

	return self
end

return Limits
