const test = require("node:test");
const assert = require("node:assert/strict");
const codex = require("../codexusage");
const rm = require("../reportmodel");
const consoleLib = require("../console");
const claudeCode = require("../claudeusage");

const DAY = 86_400_000;
const D1 = Date.parse("2026-12-20T00:00:00Z");
const starts = [D1, D1 + DAY];
const usage = (providerID, id, input, cost) => ({
  model: { id, providerID },
  steps: 1,
  cost: cost ?? 0,
  tokens: { input, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});
const report = (days) => ({ starts, perDay: days.map((models) => ({ models })) });
const pricing = () => ({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0 });

test("Codex's cached input and reasoning are not counted twice", () => {
  const rows = codex.parse("ok\r\n2026-12-20T23\tgpt-x\t2\t100\t80\t0\t10\t4\r\nbroken\r\n");
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].usage.tokens, { input: 20, output: 6, reasoning: 4, cache: { read: 80, write: 0 } });
  assert.equal(rm.processed(rows[0].usage.tokens), 110);
  assert.deepEqual(codex.perDay(rows, starts).map((d) => d.length), [1, 0]);
  assert.equal(codex.parse("error"), undefined);
});

test("with the Console, this computer's OpenCode usage is left out", () => {
  const merged = rm.merge(
    starts,
    report([[usage("opencode-go", "a", 100, 2)], []]),
    report([[usage("opencode", "a", 60), usage("claude-agent", "opus", 1_000_000)], [usage("anthropic", "opus", 5)]]),
    [[usage("openai", "gpt-x", 7)], []],
  );
  const sum = rm.totals(merged.whole, rm.valuation("all", pricing));
  assert.equal(sum.processed, 1_000_112);
  assert.equal((sum.value - sum.listed).toFixed(2), "2.00");
  assert.equal(merged.whole.activeDays, 2);
  const series = rm.providerSeries(merged.perDay, 2, "tokens", rm.valuation("all", pricing));
  assert.deepEqual(series.map((s) => [s.key, s.total]), [["claude", 1_000_005], ["opencode", 100], ["gpt", 7]]);
});

test("without the Console, this computer counts whole", () => {
  const merged = rm.merge(starts, undefined, report([[usage("opencode", "a", 60)], []]), undefined);
  assert.equal(rm.totals(merged.whole, rm.valuation("all", pricing)).processed, 60);
});

test("Claude Code's rows count as Claude, at list price", () => {
  const rows = claudeCode.parse("ok\r\n2026-12-20T10\tclaude-x\t2\t10\t80\t5\t20\nbroken\n");
  assert.equal(rows.length, 1);
  assert.equal(rm.processed(rows[0].usage.tokens), 115);
  assert.equal(rm.providerKey(rows[0].usage.model.providerID), "claude");
  assert.equal(claudeCode.parse("error"), undefined);
});

test("the provider filter narrows totals, days and models", () => {
  const merged = rm.merge(starts, undefined, report([[usage("opencode", "a", 60)], [usage("anthropic", "o", 5)]]), undefined);
  assert.deepEqual(rm.providersIn(merged), ["opencode", "claude"]);
  const only = rm.only(merged, ["claude"]);
  assert.equal(rm.totals(only.whole, rm.valuation("all", pricing)).processed, 5);
  assert.deepEqual([only.whole.steps, only.whole.activeDays], [1, 1]);
  assert.deepEqual(only.perDay.map((d) => d.models.length), [0, 1]);
});

test("providers on this computer or its network read as one", () => {
  rm.setProviders([
    { id: "basalt", settings: { baseURL: "http://127.0.0.1:8081/v1" } },
    { id: "lan", settings: { baseURL: "http://192.168.1.20:11434" } },
    { id: "cloud", settings: { baseURL: "https://api.example.com/v1" } },
    { id: "openai" },
  ]);
  assert.deepEqual(["basalt", "lan", "cloud", "openai"].map(rm.providerKey), ["local", "local", "cloud", "gpt"]);
  rm.setProviders([]);
});

test("the Console history: all once, then the last week laid over it", () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  const row = (day, requests) => ({ day, userId: "person@example.com", provider: "opencode", model: "m", requests, input: 1, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 });
  assert.equal(consoleLib.rangeFor(undefined, now), "90d");
  const first = consoleLib.mergeHistory(undefined, [row("2026-11-01", 1), row("2026-12-21", 2)], "90d", now);
  assert.equal(consoleLib.rangeFor(first, now + 3_600_000), "7d");
  assert.equal(consoleLib.rangeFor(first, now + 7 * DAY), "90d");
  const next = consoleLib.mergeHistory(first, [row("2026-12-21", 5)], "7d", now);
  assert.deepEqual(next.rows.map((r) => [r.day, r.requests]), [["2026-11-01", 1], ["2026-12-21", 5]]);
  assert.doesNotMatch(JSON.stringify(next), /example\.com/);
  assert.equal(consoleLib.toStats(next.rows, 90, now).whole.sessions, 1);
});

test("Claude and GPT never fold into the rest", () => {
  const days = [["a", "b", "c", "d", "e"].map((id, i) => usage(id, id, 100 + i)).concat(usage("openai", "g", 1), usage("anthropic", "o", 2))];
  const keys = rm.providerSeries([{ models: days[0] }], 1, "tokens", rm.valuation("all", pricing)).map((s) => s.key);
  assert.deepEqual(keys, ["e", "d", "c", "claude", "gpt", "other"]);
});
