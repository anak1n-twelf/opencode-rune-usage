--!strict
-- Session statistics, folded as DeepSeek Harness folds them, from OpenCode's messages.
-- Ported from opencode-go-usage/src/session-stats.ts and stats-chip.tsx.
--
-- - turns: distinct user turns that got at least one assistant step;
-- - steps: assistant messages (one model request each);
-- - LLM time: sum of (completed - created) over settled steps;
-- - tool time: sum of (completed - created) over settled tool calls;
-- - TTFT: sum of (firstToken - created) / steps that recorded a first token;
-- - TPS: OpenCode's measure, sum of (output + reasoning) / sum of (streamed - firstToken), except for steps that
--   arrived in one burst (see decodeWindow), which count from the request's start instead.

local PAGE = 200
local MAX_PAGES = 50
local TAIL = 30
local MAX_SESSIONS = 50
-- Some providers (local servers, proxies) hold a short answer back and send it in one chunk, so its tokens land a
-- few milliseconds apart and (streamed - firstToken) says nothing about how fast it was generated: hundreds of
-- tokens over 15 ms read as 20000 tok/s. A step faster than this, over a window shorter than BURST_MS, is a burst.
local BURST_MS = 500
local BURST_TPS = 1000

-- A message reduced to what the statistics read, so a long session's text is not kept.
export type Msg = {
	id: string,
	type: string,
	created: number,
	firstToken: number?,
	streamed: number?,
	completed: number?,
	tokens: number,
	toolMs: number,
}

export type Stats = {
	turns: number,
	steps: number,
	llmMs: number,
	toolMs: number,
	ttftMs: number,
	ttftSteps: number,
	decodeMs: number,
	decodeTokens: number,
}

local M = {}

local function num(v: any): number?
	return if type(v) == "number" then v else nil
end

function M.compact(raw: any): Msg?
	if type(raw) ~= "table" or type(raw.id) ~= "string" then
		return nil
	end
	local time = if type(raw.time) == "table" then raw.time else {}
	local toolMs = 0
	if raw.type == "assistant" and type(raw.content) == "table" then
		for _, part in raw.content do
			if type(part) == "table" and part.type == "tool" and type(part.time) == "table" then
				local c, s = num(part.time.completed), num(part.time.created)
				if c and s then
					toolMs += math.max(0, c - s)
				end
			end
		end
	end
	local tokens = 0
	if type(raw.tokens) == "table" then
		tokens = (num(raw.tokens.output) or 0) + (num(raw.tokens.reasoning) or 0)
	end
	return {
		id = raw.id,
		type = tostring(raw.type),
		created = num(time.created) or 0,
		firstToken = num(time.firstToken),
		streamed = num(time.streamed),
		completed = num(time.completed),
		tokens = tokens,
		toolMs = toolMs,
	}
end

-- The milliseconds a step's tokens are spread over for its speed: (streamed - firstToken), or for a burst the whole
-- wait from the request (streamed - created), which holds the generation the provider hid behind its first token.
-- nil while the step has not streamed.
function M.decodeWindow(m: Msg): number?
	if not m.streamed then
		return nil
	end
	local window = math.max(0, m.streamed - (m.firstToken or m.created))
	if m.tokens > 0 and window < BURST_MS and m.tokens / (window / 1000) > BURST_TPS then
		return math.max(window, m.streamed - m.created)
	end
	return window
end

function M.derive(messages: { Msg }): Stats
	local turns: { [number]: boolean } = {}
	local turnCount = 0
	local turn = 0
	local s: Stats = { turns = 0, steps = 0, llmMs = 0, toolMs = 0, ttftMs = 0, ttftSteps = 0, decodeMs = 0, decodeTokens = 0 }
	for _, m in messages do
		if m.type == "user" then
			turn += 1
		elseif m.type == "assistant" then
			if not turns[turn] then
				turns[turn] = true
				turnCount += 1
			end
			s.steps += 1
			if m.completed then
				s.llmMs += math.max(0, m.completed - m.created)
			end
			if m.firstToken then
				s.ttftMs += math.max(0, m.firstToken - m.created)
				s.ttftSteps += 1
			end
			local window = M.decodeWindow(m)
			if window then
				s.decodeMs += window
				s.decodeTokens += m.tokens
			end
			s.toolMs += m.toolMs
		end
	end
	s.turns = turnCount
	return s
end

function M.sessionTps(s: Stats): number?
	if s.decodeMs > 0 and s.decodeTokens > 0 then
		return s.decodeTokens / (s.decodeMs / 1000)
	end
	return nil
end

-- OpenCode's turn boundary: the nearest prompt in sessions without idle markers, else the first prompt after one.
local function inputIndex(messages: { Msg }, finish: number, legacy: boolean): number
	local input = 0
	for i = finish - 1, 1, -1 do
		local t = messages[i].type
		if t == "idle" then
			return input
		end
		if t == "user" or t == "synthetic" then
			if legacy then
				return i
			end
			input = i
		end
	end
	return input
end

-- The speed OpenCode prints under the newest answer that has one (SessionTurn.tokensPerSecond).
function M.turnTps(messages: { Msg }): number?
	local legacy = true
	for _, m in messages do
		if m.type == "idle" then
			legacy = false
			break
		end
	end
	local i = #messages
	while i >= 1 do
		if messages[i].type == "assistant" then
			local start = inputIndex(messages, i + 1, legacy)
			local steps, settled, total, output = 0, 0, 0, 0
			for j = start + 1, i do
				local m = messages[j]
				if m.type == "assistant" then
					steps += 1
					output += m.tokens
					local window = M.decodeWindow(m)
					if window then
						settled += 1
						total += window
					end
				end
			end
			if steps > 0 and settled == steps and output > 0 and total > 0 then
				return output / (total / 1000)
			end
			-- Skip to the turn before this one.
			i = math.max(0, start)
		end
		i -= 1
	end
	return nil
end

-- "45.2s" under a minute, "2m42s" from there on.
function M.formatDuration(ms: number): string
	local seconds = ms / 1000
	if seconds < 60 then
		return `{math.floor(seconds * 10 + 0.5) / 10}s`
	end
	local whole = math.floor(seconds + 0.5)
	return `{whole // 60}m{whole % 60}s`
end

-- A per-session cache of compact messages: history read once in pages, then the newest tail re-read as the
-- session's messagesVersion moves.
function M.newStore(ctx: any)
	local server = ctx:GetService("Server")
	local changed = ctx:CreateSignal()
	local disposed = false
	ctx.Disposing:Connect(function()
		disposed = true
	end)

	type Entry = {
		byId: { [string]: Msg },
		sorted: { Msg }?,
		loaded: boolean,
		busy: boolean,
		seenVersion: number,
		wantVersion: number,
		usedAt: number,
		stats: Stats?,
		turnTps: number?,
	}
	local entries: { [string]: Entry } = {}
	local clock = 0

	local function evict()
		local count, oldestKey, oldestAt = 0, nil, math.huge
		for key, e in entries do
			count += 1
			if not e.busy and e.usedAt < oldestAt then
				oldestKey, oldestAt = key, e.usedAt
			end
		end
		if count > MAX_SESSIONS and oldestKey then
			entries[oldestKey] = nil
		end
	end

	local function merge(e: Entry, list: any)
		if type(list) ~= "table" then
			return
		end
		for _, raw in list do
			local m = M.compact(raw)
			if m then
				e.byId[m.id] = m
			end
		end
		e.sorted = nil
		e.stats = nil
	end

	local function base(sessionId: string): string
		return "/api/session/" .. server:EncodeUri(sessionId) .. "/message"
	end

	-- Reads the whole history (first time) or the newest tail. Yields.
	local function load(key: string, sessionId: string)
		local e = entries[key]
		if not e or e.busy or disposed then
			return
		end
		e.busy = true
		local target = e.wantVersion
		local ok = pcall(function()
			if not e.loaded then
				local cursor: string? = nil
				for _ = 1, MAX_PAGES do
					local path = if cursor
						then base(sessionId) .. "?cursor=" .. server:EncodeUri(cursor)
						else base(sessionId) .. "?order=asc&limit=" .. PAGE
					local res = server:RequestAsync("GET", path)
					if disposed or not res.ok or type(res.json) ~= "table" then
						break
					end
					local data = res.json.data
					merge(e, data)
					local nextCursor = type(res.json.cursor) == "table" and res.json.cursor.next or nil
					if type(nextCursor) ~= "string" or type(data) ~= "table" or #data == 0 then
						break
					end
					cursor = nextCursor
				end
				e.loaded = true
			else
				local res = server:RequestAsync("GET", base(sessionId) .. "?order=desc&limit=" .. TAIL)
				if res.ok and type(res.json) == "table" then
					merge(e, res.json.data)
				end
			end
		end)
		e.busy = false
		e.seenVersion = target
		if disposed then
			return
		end
		if not ok then
			e.loaded = true
		end
		changed:Fire()
		-- The session moved on while we read: read the tail again, after a breath so streaming stays cheap.
		if e.wantVersion ~= e.seenVersion then
			task.delay(1.5, function()
				load(key, sessionId)
			end)
		end
	end

	local store = {}
	store.changed = changed

	-- What a render shows for a session. Never yields; schedules reads as the session's messages move.
	function store.get(serverId: string, sessionId: string, messagesVersion: number): (Stats?, number?)
		local key = serverId .. "\n" .. sessionId
		local e = entries[key]
		if not e then
			e = { byId = {}, loaded = false, busy = false, seenVersion = -1, wantVersion = messagesVersion, usedAt = 0 }
			entries[key] = e
			evict()
		end
		clock += 1
		e.usedAt = clock
		e.wantVersion = messagesVersion
		if not e.busy and e.seenVersion ~= messagesVersion and not disposed then
			e.busy = true -- held until the deferred read starts, so a burst of renders schedules one read
			task.defer(function()
				e.busy = false
				load(key, sessionId)
			end)
		end
		if not e.loaded then
			return nil, nil
		end
		if not e.stats then
			local list = {}
			for _, m in e.byId do
				table.insert(list, m)
			end
			table.sort(list, function(a, b)
				if a.created ~= b.created then
					return a.created < b.created
				end
				return a.id < b.id
			end)
			e.sorted = list
			e.stats = M.derive(list)
			e.turnTps = M.turnTps(list)
		end
		return e.stats, e.turnTps
	end

	return store
end

return M
