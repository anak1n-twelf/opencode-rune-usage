const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Plan = require("../planlimits");
const claude = require("../claude");
const gpt = require("../gpt");

const now = Date.parse("2026-12-21T06:00:00Z");
const HOUR = 3_600_000;
const integrations = (id, method) => ({ data: [{ id, connections: [{ type: "credential", id: "c1", label: "x", method }] }] });

test("no code reads a login or calls a vendor's private endpoint", () => {
  for (const file of ["claude.js", "gpt.js", "planlimits.js", "codexusage.js", "claudeusage.js"]) {
    const text = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    assert.doesNotMatch(text, /auth\.json|\.credentials|accessToken|access_token|Bearer|https?:\/\//, file);
  }
});

test("only a subscription connected in OpenCode counts", () => {
  assert.equal(Plan.connection(integrations("openai", "oauth"), "openai", "oauth").id, "c1");
  assert.equal(Plan.connection(integrations("openai", "key"), "openai", "oauth"), undefined);
  assert.equal(Plan.connection({ data: [{ id: "openai", connections: [{ type: "env", name: "OPENAI_API_KEY" }] }] }, "openai", "oauth"), undefined);
  assert.equal(Plan.connection(undefined, "openai", "oauth"), undefined);
});

test("windows: not started, passed, and backing off", () => {
  assert.deepEqual(Plan.windows(undefined, now), []);
  const [idle] = Plan.windows({ rolling: { percent: 0, limited: false } }, now);
  assert.equal(idle.resetsAt, now + 5 * HOUR);
  const [fresh] = Plan.windows({ rolling: { percent: 90, limited: false, resetsAt: now - 1 } }, now);
  assert.equal(fresh.used, 0);
  assert.equal(Plan.backoff(1), 600_000);
  assert.equal(Plan.backoff(20), HOUR);
});

test("Claude Code's usage report", () => {
  assert.equal(claude.folderOf({ data: [{ id: "claude-agent", settings: { configDir: ["~/.a", "~/.b"] } }] }), "~/.a");
  assert.equal(claude.folderOf({ data: [] }), "");
  const limits = [
    { kind: "session", percent: 24, resets_at: "2026-12-21T07:00:00+00:00" },
    { kind: "weekly_all", percent: 100, resets_at: null },
    { kind: "something_new", percent: 3 },
  ];
  const { meters } = claude.parse("noise\n" + JSON.stringify({ type: "assistant", usage_report: { rate_limits: { limits } } }));
  assert.deepEqual(Object.keys(meters), ["rolling", "weekly"]);
  assert.equal(claude.windows(meters, now)[0].elapsed, 80);
  assert.equal(meters.weekly.limited, true);
  assert.deepEqual(claude.parse(""), { error: "signin" });
  assert.deepEqual(claude.parse('{"usage_report":{"rate_limits":null}}'), { error: "network" });
  assert.deepEqual(claude.parse("none\r\n"), { error: "missing" });
});

test("Codex's answers", () => {
  const toml = fs.readFileSync(path.join(__dirname, "../plugin.toml"), "utf8");
  assert.equal(gpt.VERSION, /^version = "([^"]+)"/m.exec(toml)[1]);
  const answer = (account, limits) =>
    JSON.stringify({ id: 2, result: { account } }) + "\r\n" + JSON.stringify({ id: 3, result: { rateLimits: limits } });
  const plus = { type: "chatgpt", email: "a@example.com" };
  const limits = {
    primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: now / 1000 + 3600 },
    secondary: { usedPercent: 94, windowDurationMins: 10080, resetsAt: now / 1000 + 3 * 86400 },
  };
  const [five, week] = gpt.windows(gpt.parse(answer(plus, limits)).meters, now);
  assert.deepEqual([five.key, five.used, five.elapsed, week.key, week.used], ["rolling", 25, 80, "weekly", 94]);
  assert.deepEqual(Object.keys(gpt.parse(answer(plus, { primary: { usedPercent: 1, windowDurationMins: 43200 } })).meters), ["monthly"]);
  assert.ok(gpt.parse(answer(plus, limits), "A@example.com").meters);
  assert.deepEqual(gpt.parse(answer(plus, limits), "b@example.com"), { error: "account" });
  assert.deepEqual(gpt.parse(answer({ type: "apiKey" }, limits)), { error: "apikey" });
  assert.deepEqual(gpt.parse(answer(null, limits)), { error: "signin" });
  assert.deepEqual(gpt.parse("none"), { error: "missing" });
  assert.deepEqual(gpt.parse(""), { error: "network" });
});

test("nothing runs until connected; one reading serves every workspace; disconnecting hides it", async () => {
  let clock = now;
  let ran = 0;
  let method = "key";
  const services = {
    System: { Now: () => clock },
    App: { Platform: "windows" },
    Server: { EncodeUri: encodeURIComponent, RequestAsync: async () => ({ ok: true, json: integrations("openai", method) }) },
    Process: {
      RunAsync: async () => {
        ran += 1;
        return { ok: true, stdout: '{"id":2,"result":{"account":{"type":"chatgpt"}}}\n{"id":3,"result":{"rateLimits":{"primary":{"usedPercent":5}}}}' };
      },
    },
  };
  global.task = { spawn: () => {}, defer: () => {}, wait: async () => {} };
  const store = gpt.new({
    GetService: (name) => services[name],
    CreateSignal: () => ({ Fire: () => {}, Version: () => 0 }),
    Disposing: { Connect: () => {} },
  });
  await store.refresh("/a");
  assert.equal(ran, 0);
  assert.equal(store.want("/a"), undefined);
  method = "oauth";
  await store.refresh("/a");
  clock += 1000;
  await store.refresh("/b");
  assert.equal(ran, 1);
  assert.equal(store.want("/b").meters.rolling.percent, 5);
  method = "key";
  await store.refresh("/a");
  assert.equal(store.want("/a"), undefined);
});
