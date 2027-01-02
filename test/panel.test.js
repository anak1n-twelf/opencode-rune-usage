"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { newHost, texts, byKey, nodes, plugin } = require("./support/host");

const DAY = 86_400_000;
const PANEL = "panel:usage";
const stats = (prompts, activity) => ({ ok: true, json: { data: { prompts, steps: 1, activeDays: 1, tokens: { input: 1 }, activity: activity ?? [] } } });
const isStats = (url) => url.includes("tools=detail");
const isYear = (url) => url.includes("timezone=UTC");

function start(options) {
  const host = newHost(options);
  plugin("init.js")(host.ctx);
  return host;
}

test("another range picked while one loads: the late answer is dropped", async () => {
  const host = start();
  const waiting = [];
  host.server = (url) => (isStats(url) ? new Promise((resolve) => waiting.push(resolve)) : Promise.resolve({ ok: false }));
  await host.settle(PANEL);
  byKey(host.tree, "gu-usage-month").onPress();
  await host.settle(PANEL);
  assert.equal(waiting.length, 2);
  waiting[0](stats(7777));
  await host.settle(PANEL);
  assert.ok(!texts(host.tree).includes("7777"));
  waiting[1](stats(3030));
  await host.settle(PANEL);
  assert.ok(texts(host.tree).includes("3030"));
});

test("statistics that fail are asked for again later, not at once", async () => {
  const host = start();
  assert.ok((await host.settle(PANEL)) < 20);
  assert.equal(host.requests.filter(isStats).length, 1);
  assert.ok(texts(host.tree).includes("stats.error"));
  await host.advance(6000);
  host.server = async (url) => (isStats(url) ? stats(5) : { ok: false });
  assert.ok((await host.settle(PANEL)) < 20);
  assert.ok(texts(host.tree).includes("5"));
  assert.equal(host.requests.filter(isYear).length, 1);
});

test("a redraw with nothing new does not build the graph or the breakdowns again", async () => {
  const host = start();
  host.server = async (url) => (isStats(url) || isYear(url) ? stats(5, [{ date: "2026-12-21", steps: 4 }]) : { ok: false });
  await host.settle(PANEL);
  assert.ok(nodes(host.tree).length > 364);
  host.render(PANEL);
  assert.ok(host.built < 60, "built " + host.built);
  host.locale = "es";
  host.render(PANEL);
  assert.ok(host.built > 364, "another language builds it again");
});

test("the graph takes the Console's days while connected, and only then", async () => {
  const at = Date.parse("2026-12-22T12:00:00Z");
  const rows = [{ day: "2026-12-20", userId: "1", provider: "opencode", model: "m", requests: 40, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }];
  const host = start({
    now: at,
    secrets: new Map([["console-key", "k"]]),
    stores: { "console-link": "id0", "cache-console-history": JSON.stringify({ at, people: {}, rows }) },
  });
  host.server = async (url) => (isStats(url) || isYear(url) ? stats(5, [{ date: "2026-12-20", steps: 4 }, { date: "2026-12-21", steps: 3 }]) : { ok: false });
  await host.settle(PANEL);
  assert.ok(texts(host.tree).includes('activity.total{"count":43}'));
  assert.equal(host.fetches.length, 0);
  host.stores["console-link"].Set("");
  await host.settle(PANEL);
  assert.ok(texts(host.tree).includes('activity.total{"count":7}'));
});

test("the Console history that fails to load is not asked for in a loop", async () => {
  const host = start({ secrets: new Map([["console-key", "k"]]), stores: { "console-link": "id0" } });
  host.server = async (url) => (isStats(url) ? stats(5) : { ok: false });
  await host.settle(PANEL);
  assert.equal(host.fetches.length, 1);
  await host.advance(301_000);
  await host.settle(PANEL);
  assert.equal(host.fetches.length, 2);
});

test("a later turn reaches the memoized session chip", async () => {
  const host = start();
  const id = "s1";
  host.sessions = { s1: { id: id, serverId: "local", busy: false, updated: 1 } };
  const step = (n) => ({ id: "m" + n, type: "assistant", tokens: { output: 100 * n }, time: { created: n * 10_000, firstToken: n * 10_000 + 1000, streamed: n * 10_000 + 2000, completed: n * 10_000 + 2000 } });
  const list = [step(1)];
  host.server = async (url) => (url.includes("/message") ? { ok: true, json: { data: [...list].reverse(), cursor: {} } } : { ok: false });
  await host.settle("slot:stats", { sessionId: id });
  await host.advance(100);
  await host.settle("slot:stats", { sessionId: id });
  const label = () => byKey(host.tree, "gu-stats-" + id).label;
  assert.match(label(), /"steps":1/);
  const tell = (type, data) => host.send("session.step." + type, { sessionID: id, assistantMessageID: "m2", ...data });
  tell("started", { started: host.now });
  await host.advance(1000);
  tell("first-token");
  await host.advance(1000);
  tell("streamed");
  tell("ended", { tokens: { output: 200 } });
  await host.settle("slot:stats", { sessionId: id });
  assert.match(label(), /"steps":2/);
});

test("the glyphs drawn are released with the plugin", async () => {
  const host = start();
  host.server = async (url) => (url.startsWith("/api/experimental/usage/limits")
    ? { ok: true, status: 200, json: { data: { go: { rolling: { percent: 40, resetsAt: host.now + 3_600_000 } } } } }
    : { ok: false, status: 500 });
  // The shell's first render asks for the limits; a reading brings the titlebar slot.
  host.render("slot:sidebar");
  await host.flush();
  assert.ok(host.contributions["slot:quota-titlebar"]);
  host.render("slot:quota-titlebar", { directory: "" });
  host.disposing.Fire();
  assert.ok(host.released.length > 0);
});


test("another window's key drops the old history at once and reads for the new one", async () => {
  const at = Date.parse("2026-12-22T12:00:00Z");
  const rows = [{ day: "2026-12-20", userId: "1", provider: "opencode", model: "m", requests: 40, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 }];
  const host = start({
    now: at,
    secrets: new Map([["console-key", "k"]]),
    stores: { "console-link": "id0", "cache-console-history": JSON.stringify({ at, people: {}, rows }) },
  });
  host.server = async (url) => (isStats(url) || isYear(url) ? stats(5, [{ date: "2026-12-21", steps: 3 }]) : { ok: false });
  await host.settle(PANEL);
  assert.ok(texts(host.tree).includes('activity.total{"count":43}'));
  host.fetches.length = 0;
  host.fetch = async () => ({ ok: true, status: 200, text: "day,user_id,provider,model,requests\n2026-12-21,u,opencode,m,7\n" });
  host.stores["console-link"].Set("id1");
  await host.settle(PANEL);
  assert.equal(host.fetches.length, 1);
  assert.ok(texts(host.tree).includes('activity.total{"count":7}'));
});

test("the graph's month names fall back when the locale writes no Latin letters", async () => {
  const host = start({ date: () => "12月22日" });
  host.server = async (url) => (isStats(url) || isYear(url) ? stats(5, [{ date: "2026-12-21", steps: 4 }]) : { ok: false });
  await host.settle(PANEL);
  assert.ok(texts(host.tree).includes("Dec"));
});


test("a key saved by an earlier version moves in one read, without losing that read", async () => {
  const at = Date.parse("2026-12-22T12:00:00Z");
  const host = start({ now: at, secrets: new Map(), stores: { "console-key": "cipher" } });
  host.run = async () => ({ ok: true, stdout: "oc_sk_old" });
  host.fetch = async () => ({ ok: true, status: 200, text: "day,user_id,provider,model,requests\n2026-12-21,u,opencode,m,6\n" });
  host.server = async (url) => (isStats(url) || isYear(url) ? stats(5, []) : { ok: false });
  await host.settle(PANEL);
  assert.equal(host.runs.length, 1);
  assert.equal(host.fetches.length, 1);
  assert.equal(host.stores["console-key"].Get(), "");
  assert.ok(texts(host.tree).includes('activity.total{"count":6}'));
  await host.settle(PANEL);
  assert.equal(host.fetches.length, 1);
});

test("the graph's weeks: Sunday first, whole weeks, busiest day darkest", () => {
  const Heat = plugin("heatmap.js");
  const today = Date.parse("2026-12-22T00:00:00Z") / DAY;
  const { weeks, total, first } = Heat.weeks(Heat.counts([{ date: "2026-12-21", steps: 8 }, { date: "2026-12-22", steps: 1 }], []), today, (ms) => String(new Date(ms).getUTCMonth()));
  assert.equal(weeks.length, 52);
  assert.ok(weeks.every((w) => w.days.length === 7 && new Date(w.days[0].at).getUTCDay() === 0));
  assert.deepEqual(weeks[51].days.map((d) => d.level), [0, 4, 1, 0, 0, 0, 0]);
  assert.deepEqual([total, first], [9, Date.parse("2026-12-21T00:00:00Z")]);
  assert.equal(weeks[0].month, "11");
});
