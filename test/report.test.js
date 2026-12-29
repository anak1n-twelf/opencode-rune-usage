"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { newHost, texts, nodes, props, byKey, plugin } = require("./support/host");

const PAGE = "page:report";
const NOW = Date.parse("2026-12-22T12:00:00Z");
const usage = (id, input) => ({ model: { id, providerID: "opencode-go" }, steps: 1, cost: 0, tokens: { input, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } });
const day = (input) => ({ ok: true, json: { data: { steps: 1, sessions: 1, prompts: 1, activeDays: 1, models: [usage("m", input)], tools: { mode: "none" } } } });
const isDay = (url) => url.includes("tools=none&") || url.endsWith("tools=none");
const catalog = (input) => ({ status: "ready", generation: 1, json: { data: [{ id: "m", providerID: "opencode-go", name: "Model", cost: [{ input, output: 0 }] }] } });

function start(options) {
  const host = newHost({ now: NOW, ...options });
  plugin("init.js")(host.ctx);
  host.server = async (url) => (url.includes("session/stats") ? day(1_000_000) : { ok: false });
  host.resources = { "/api/model": catalog(2), "/api/provider": { status: "ready", generation: 1, json: { data: [] } } };
  return host;
}
const cells = (tree) => nodes(tree).map(props).filter((p) => p.cursor === "crosshair");
const press = (tree, key) => byKey(tree, key).onPress();
const chartOf = (tree) => nodes(tree).filter((n) => n.type === "image").map(props).find((p) => p.fit === "fill").image.svg;

test("the pointer over the chart redraws the tooltip, not the report", async () => {
  const host = start();
  await host.settle(PAGE);
  const whole = nodes(host.tree).length;
  cells(host.tree)[2].onHover({ entered: true });
  host.render(PAGE);
  host.offsets = 0;
  cells(host.tree)[3].onHover({ entered: true });
  const tree = host.render(PAGE);
  assert.ok(host.built < whole / 5, host.built + " of " + whole);
  assert.ok(host.offsets < 10, "offsets " + host.offsets);
  assert.ok(texts(tree).some((t) => t === "monthDay 2026-11-26T00:00:00.000Z"));
  cells(host.tree)[3].onHover({ entered: false });
  assert.ok(!texts(host.render(PAGE)).some((t) => t === "monthDay 2026-11-26T00:00:00.000Z"));
});

test("prices that arrive after the report reach the chart", async () => {
  const host = start();
  const late = host.resources["/api/model"];
  host.resources["/api/model"] = { status: "loading", generation: 0 };
  await host.settle(PAGE);
  press(host.tree, "gu-view:cost");
  await host.settle(PAGE);
  const flat = chartOf(host.tree);
  host.resources["/api/model"] = late;
  await host.settle(PAGE);
  assert.notEqual(chartOf(host.tree), flat);
});

test("another range of a fresh Console history does not leave the page loading", async () => {
  const history = JSON.stringify({ at: NOW - 60_000, people: {}, rows: [{ day: "2026-12-21", userId: "1", provider: "opencode", model: "m", requests: 4, input: 9, output: 0, cacheRead: 0, cacheWrite: 0, cost: 1 }] });
  const host = start({ secrets: new Map([["console-key", "k"]]), stores: { "console-link": "id0", "cache-console-history": history } });
  await host.settle(PAGE);
  press(host.tree, "gu-source:console");
  await host.settle(PAGE);
  press(host.tree, "gu-range:week");
  await host.settle(PAGE);
  assert.equal(byKey(host.tree, "gu-refresh").disabled, false);
  assert.equal(host.fetches.length, 0);
});

test("days that fail are named and asked for again", async () => {
  const host = start();
  const good = host.server;
  let left = 4;
  host.server = async (url) => (isDay(url) && left-- > 0 ? { ok: false } : good(url));
  await host.settle(PAGE);
  assert.ok(texts(host.tree).includes("report.partial"));
  await host.advance(6000);
  await host.settle(PAGE);
  assert.ok(!texts(host.tree).includes("report.partial"));
  assert.equal(host.requests.filter(isDay).length, 34);
});

test("a filtered report still says it is incomplete, and a new choice is drawn", async () => {
  const host = start();
  const whole = day(5);
  whole.json.data.models.push({ ...usage("c", 7), model: { id: "c", providerID: "claude-agent" } });
  host.server = async (url) => (isDay(url) ? { ok: false } : url.includes("session/stats") ? whole : { ok: false });
  await host.settle(PAGE);
  press(host.tree, "gu-provider:claude");
  await host.settle(PAGE);
  assert.ok(texts(host.tree).includes("report.partial"));
  assert.equal(byKey(host.tree, "gu-provider:claude").variant, "neutral");
  press(host.tree, "gu-breakdown:day");
  await host.settle(PAGE);
  assert.ok(texts(host.tree).includes("report.col.day"));
});

test("disconnecting the Console removes its figures", async () => {
  const history = JSON.stringify({ at: NOW, people: {}, rows: [{ day: "2026-12-21", userId: "1", provider: "opencode", model: "m", requests: 4, input: 9, output: 0, cacheRead: 0, cacheWrite: 0, cost: 1 }] });
  const host = start({ secrets: new Map([["console-key", "k"]]), stores: { "console-link": "id0", "cache-console-history": history } });
  await host.settle(PAGE);
  press(host.tree, "gu-source:console");
  await host.settle(PAGE);
  press(host.tree, "gu-console-disconnect");
  await host.settle(PAGE);
  assert.equal(host.stores["cache-console-history"].Get(), "");
  assert.equal(host.secrets.size, 0);
  assert.ok(byKey(host.tree, "gu-console-key"));
});

test("every text the code asks for is in every catalog", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const root = path.join(__dirname, "..");
  const localeDir = path.join(root, "locales");
  const catalogs = fs
    .readdirSync(localeDir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => JSON.parse(fs.readFileSync(path.join(localeDir, name), "utf8")));
  for (const catalog of catalogs) assert.deepEqual(Object.keys(catalog).sort(), Object.keys(catalogs[0]).sort());
  for (const file of fs.readdirSync(root).filter((name) => name.endsWith(".js"))) {
    for (const [, key] of fs.readFileSync(path.join(root, file), "utf8").matchAll(/f\.t\("([\w.]+)"[,)]/g)) {
      assert.ok(key in catalogs[0] || key + ".other" in catalogs[0], file + ": " + key);
    }
  }
});
