"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { newHost, texts, byKey, plugin } = require("./support/host");
const consoleLib = require("../console");
const limitsLib = require("../limits");
const model = require("../reportmodel");
const chart = require("../chart");

const NOW = Date.parse("2026-12-22T12:00:00Z");
const DAY = 86_400_000;
const usage = (id, input) => ({ model: { id, providerID: "opencode-go" }, steps: 1, cost: 0, tokens: { input, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } });

test("Console CSV needs the export headers", () => {
  assert.throws(() => consoleLib.parse(""), (err) => err.name === "ConsoleParseError" && err.code === "invalid_csv");
  assert.throws(() => consoleLib.parse("<html>not the export</html>"), (err) => err.code === "invalid_csv");
  const rows = consoleLib.parse("day,requests,model,provider\n2026-12-21,3,m,opencode\n");
  assert.deepEqual(rows.map((r) => [r.day, r.requests, r.model, r.provider]), [["2026-12-21", 3, "m", "opencode"]]);
});

test("a bad Console answer keeps the history and says so", async () => {
  const cache = { at: NOW - 3_600_000, people: {}, rows: [{ day: "2026-12-21", userId: "1", provider: "opencode", model: "m", requests: 4, input: 9, output: 0, cacheRead: 0, cacheWrite: 0, cost: 1 }] };
  const history = JSON.stringify(cache);
  const host = newHost({ now: NOW, secrets: new Map([["console-key", "k"]]), stores: { "console-link": "id0", "cache-console-history": history } });
  plugin("init.js")(host.ctx);
  host.server = async () => ({ ok: true, json: { data: { steps: 0, sessions: 0, prompts: 0, activeDays: 0, models: [], tools: { mode: "none" } } } });
  host.resources = { "/api/model": { status: "ready", generation: 1, json: { data: [] } }, "/api/provider": { status: "ready", generation: 1, json: { data: [] } } };
  host.fetch = async () => ({ ok: true, status: 200, text: "<html>error page</html>" });
  await host.settle("page:report");
  assert.equal(host.stores["cache-console-history"].Get(), history);
  assert.ok(texts(host.tree).includes("console.error.server"));
});

test("failed buckets are missing in the series and skipped by the chart", () => {
  const valuation = model.valuation("local", () => undefined);
  const stats = [{ models: [usage("m", 10)] }, false, { models: [usage("m", 20)] }];
  const series = model.providerSeries(stats, 3, "tokens", valuation);
  assert.deepEqual(series[0].values, [10, null, 20]);
  assert.equal(series[0].total, 30);
  const [withGap] = chart.svg([{ key: "a", color: "#112233", values: [10, null, 20] }], 3, "#000000");
  const [withZero] = chart.svg([{ key: "a", color: "#112233", values: [10, 0, 20] }], 3, "#000000");
  assert.ok(!withGap.includes("NaN"));
  assert.notEqual(withGap, withZero);
});

test("limits failures back off and a 404 stops polling until a manual refresh", async () => {
  const host = newHost({ now: NOW });
  const limits = limitsLib.new(host.ctx);
  let calls = 0;
  host.server = async () => {
    calls += 1;
    return { ok: false, status: 500, error: "server" };
  };
  await limits.refresh("/a");
  assert.equal(calls, 1);
  assert.equal(limits.peek("/a").backoff, 60);
  assert.equal(limits.peek("/a").errorAt, NOW);
  limits.want("/a", limitsLib.SLOW);
  await host.advance(30_000);
  assert.equal(calls, 1);
  await host.advance(35_000);
  assert.equal(calls, 2);
  assert.equal(limits.peek("/a").backoff, 120);

  const host2 = newHost({ now: NOW });
  const limits2 = limitsLib.new(host2.ctx);
  let calls2 = 0;
  host2.server = async () => {
    calls2 += 1;
    return { ok: false, status: 404, error: "notfound" };
  };
  await limits2.refresh("/b");
  assert.equal(calls2, 1);
  assert.equal(limits2.peek("/b").stopped, true);
  limits2.want("/b", limitsLib.SLOW);
  await host2.advance(130_000);
  assert.equal(calls2, 1);
  await limits2.refresh("/b");
  assert.equal(calls2, 2);
  assert.equal(limits2.peek("/b").stopped, true);
});

test("percent uses the language's decimal separator", () => {
  const host = newHost({ now: NOW });
  const i18n = host.ctx.GetService("I18n");
  i18n.Number = (n, opts) => String(n).replace(".", ",");
  const f = require("../util").new(host.ctx);
  assert.equal(f.percent(0.05), "<0,1%");
});

test("a hidden window pauses the clock and resumes when shown", async () => {
  const host = newHost({ now: NOW });
  plugin("init.js")(host.ctx);
  host.visibility.Fire(false);
  const fired = host.fired;
  await host.advance(95_000);
  assert.equal(host.fired, fired);
  host.visibility.Fire(true);
  assert.ok(host.fired > fired);
  await host.advance(31_000);
  assert.ok(host.fired > fired + 1);
});

test("a refresh abandons the local load in flight", async () => {
  const host = newHost({ now: NOW });
  plugin("init.js")(host.ctx);
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  let calls = 0;
  host.server = async (url) => {
    calls += 1;
    if (calls === 1) {
      await held;
      return { ok: false, status: 500 };
    }
    if (url.includes("session/stats")) {
      return { ok: true, json: { data: { steps: 1, sessions: 1, prompts: 1, activeDays: 1, models: [usage("m", 5)], tools: { mode: "none" } } } };
    }
    return { ok: false, status: 500 };
  };
  host.resources = { "/api/model": { status: "ready", generation: 1, json: { data: [] } }, "/api/provider": { status: "ready", generation: 1, json: { data: [] } } };
  host.tree = host.render("page:report");
  await host.flush();
  const first = calls;
  byKey(host.tree, "gu-refresh").onPress();
  await host.settle("page:report");
  release();
  await host.settle("page:report");
  assert.ok(calls > first);
  assert.ok(!texts(host.tree).includes("stats.error"));
});

test("an export that starts with a byte order mark is read", () => {
  const rows = consoleLib.parse("\uFEFFday,requests,model,provider\n2026-12-21,3,m,opencode\n");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].day, "2026-12-21");
});

test("a manual refresh during a read asks again once it ends", async () => {
  const host = newHost({ now: NOW });
  const limits = limitsLib.new(host.ctx);
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  let calls = 0;
  host.server = async () => {
    calls += 1;
    if (calls === 1) {
      await held;
    }
    return { ok: false, status: 404, error: "notfound" };
  };
  const first = limits.refresh("/a");
  await limits.refresh("/a");
  assert.equal(calls, 1);
  release();
  await first;
  assert.equal(calls, 2);
});

function reportHost() {
  const host = newHost({ now: NOW });
  plugin("init.js")(host.ctx);
  host.statsUrls = [];
  host.server = async (url) => {
    if (url.includes("session/stats")) {
      host.statsUrls.push(url);
      return { ok: true, json: { data: { steps: 1, sessions: 1, prompts: 1, activeDays: 1, models: [usage("m", 5)], tools: { mode: "none" } } } };
    }
    return { ok: false, status: 500 };
  };
  host.resources = { "/api/model": { status: "ready", generation: 1, json: { data: [] } }, "/api/provider": { status: "ready", generation: 1, json: { data: [] } } };
  return host;
}

test("a refresh reads the closed days again", async () => {
  const host = reportHost();
  await host.settle("page:report");
  const first = host.statsUrls.length;
  assert.ok(first > 2);
  host.statsUrls = [];
  byKey(host.tree, "gu-refresh").onPress();
  await host.settle("page:report");
  assert.ok(host.statsUrls.length >= first, `${host.statsUrls.length} of ${first} reads`);
});

test("showing the window again wakes the report", () => {
  const host = newHost({ now: NOW });
  const { ctx } = host;
  const Report = require("../report");
  const create = Report.new;
  let report;
  Report.new = (...args) => (report = create(...args));
  try {
    plugin("init.js")(ctx);
  } finally {
    Report.new = create;
  }
  host.visibility.Fire(false);
  const before = report.changed.Version();
  host.visibility.Fire(true);
  assert.notEqual(report.changed.Version(), before);
});