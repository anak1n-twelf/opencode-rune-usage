"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { newHost, byKey, plugin } = require("./support/host");

const NOW = Date.parse("2026-12-22T12:00:00Z");
const LIMITS = "/api/experimental/usage/limits";
const goLimits = (now) => ({
  data: {
    go: {
      rolling: { percent: 40, resetsAt: now + 3_600_000 },
      weekly: { percent: 20, resetsAt: now + 7 * 86_400_000 },
    },
  },
});

// `nodes()` only descends arrays; settings rows hold their single control as a plain child node.
function findKey(tree, key) {
  if (Array.isArray(tree)) {
    for (const item of tree) {
      const found = findKey(item, key);
      if (found) {
        return found;
      }
    }
    return undefined;
  }
  if (!tree || typeof tree !== "object" || !tree.type || !Array.isArray(tree.args)) {
    return undefined;
  }
  const props = Object.assign({}, ...tree.args.filter((arg) => arg && typeof arg === "object" && !Array.isArray(arg) && !arg.type));
  if (props.key === key) {
    return props;
  }
  for (const arg of tree.args) {
    const found = findKey(arg, key);
    if (found) {
      return found;
    }
  }
  return undefined;
}

function start(options, limitsAnswer) {
  const host = newHost({ now: NOW, ...options });
  host.server = async (url) => {
    if (url.startsWith(LIMITS)) {
      return { ok: true, status: 200, json: limitsAnswer ? limitsAnswer(host) : { data: null } };
    }
    return { ok: false, status: 500 };
  };
  plugin("init.js")(host.ctx);
  return host;
}

test("no titlebar.end slot or always-in-titlebar item without quota data", async () => {
  const host = start();
  // The shell's first render asks for the limits; with data:null there is nothing to draw.
  host.render("slot:sidebar");
  await host.flush();
  assert.equal(host.contributions["slot:quota-titlebar"], undefined);
  assert.deepEqual(Object.keys(host.contributions).filter((key) => key.startsWith("titlebar:")), []);
  for (const [key, spec] of Object.entries(host.contributions)) {
    assert.notEqual(spec.at, "titlebar.end", key);
    assert.notEqual(spec.alwaysInTitlebar, true, key);
  }
});

test("the titlebar slot follows the route directory on Home and Draft", async () => {
  const dir = "/repo";
  const host = newHost({ now: NOW, route: { kind: "home", directory: dir } });
  host.routed = undefined;
  host.server = async (url) => {
    if (url.startsWith(LIMITS)) {
      return url.includes(encodeURIComponent(dir))
        ? { ok: true, status: 200, json: goLimits(NOW) }
        : { ok: true, status: 200, json: { data: null } };
    }
    return { ok: false, status: 500 };
  };
  plugin("init.js")(host.ctx);
  host.render("slot:sidebar", { directory: dir });
  await host.flush();
  assert.ok(host.contributions["slot:quota-titlebar"], "registered for the Home project directory");
  assert.ok(byKey(host.render("slot:quota-titlebar", { directory: dir }), "gu-quota-"));

  host.setRoute({ kind: "draft", directory: "/other" });
  await host.flush();
  assert.equal(host.contributions["slot:quota-titlebar"], undefined, "another directory withdraws it");
  host.setRoute({ kind: "draft", directory: dir });
  await host.flush();
  assert.ok(host.contributions["slot:quota-titlebar"], "registered for the Draft directory");
});

test("the titlebar slot falls back to the composer directory when the route has none", async () => {
  const dir = "/repo";
  const host = newHost({ now: NOW, route: undefined, composerDirectory: dir });
  host.routed = undefined;
  host.server = async (url) => {
    if (url.startsWith(LIMITS)) {
      return url.includes(encodeURIComponent(dir))
        ? { ok: true, status: 200, json: goLimits(NOW) }
        : { ok: true, status: 200, json: { data: null } };
    }
    return { ok: false, status: 500 };
  };
  plugin("init.js")(host.ctx);
  host.render("slot:sidebar", { directory: dir });
  await host.flush();
  assert.ok(host.contributions["slot:quota-titlebar"]);
});

test("Sessions.RoutedChanged re-syncs the titlebar slot", async () => {
  const dir = "/repo";
  const host = newHost({ now: NOW, route: undefined });
  host.routed = undefined;
  host.server = async (url) => {
    if (url.startsWith(LIMITS)) {
      return url.includes(encodeURIComponent(dir))
        ? { ok: true, status: 200, json: goLimits(NOW) }
        : { ok: true, status: 200, json: { data: null } };
    }
    return { ok: false, status: 500 };
  };
  plugin("init.js")(host.ctx);
  host.render("slot:sidebar", { directory: dir });
  await host.flush();
  assert.equal(host.contributions["slot:quota-titlebar"], undefined);
  host.routed = { directory: dir };
  host.routedChanged.Fire();
  assert.ok(host.contributions["slot:quota-titlebar"]);
});

test("the titlebar slot appears when quota data arrives", async () => {
  const host = start();
  host.render("slot:sidebar");
  await host.flush();
  assert.equal(host.contributions["slot:quota-titlebar"], undefined);
  host.server = async (url) => (url.startsWith(LIMITS) ? { ok: true, status: 200, json: goLimits(NOW) } : { ok: false, status: 500 });
  host.contributions["command:refresh"].run();
  await host.flush();
  assert.ok(host.contributions["slot:quota-titlebar"]);
  assert.ok(byKey(host.render("slot:quota-titlebar", { directory: "" }), "gu-quota-"));
});

test("the titlebar slot follows quota data and its display preference", async () => {
  const host = start(undefined, () => goLimits(NOW));
  host.render("slot:sidebar");
  await host.flush();
  assert.ok(host.contributions["slot:quota-titlebar"], "the slot is added when limits arrive");
  const tree = host.render("slot:quota-titlebar", { directory: "" });
  assert.ok(byKey(tree, "gu-quota-"), "the pill is drawn");

  const prefs = host.stores["displayPreferences"];
  prefs.Set({ ...prefs.Get(), showQuotaTitlebar: false });
  assert.equal(host.contributions["slot:quota-titlebar"], undefined, "turning the preference off withdraws it");
  prefs.Set({ ...prefs.Get(), showQuotaTitlebar: true });
  assert.ok(host.contributions["slot:quota-titlebar"], "turning it back on adds it again");

  host.server = async (url) => (url.startsWith(LIMITS) ? { ok: true, status: 200, json: { data: null } } : { ok: false, status: 500 });
  host.contributions["command:refresh"].run();
  await host.flush();
  assert.equal(host.contributions["slot:quota-titlebar"], undefined, "losing the figures withdraws it");
});

test("the titlebar slot stays out when its preference is off even with quota data", async () => {
  const prefs = {
    chip: "used",
    sidebar: "used",
    number: "monthly",
    showStatsChip: true,
    showQuotaChip: true,
    showQuotaTitlebar: false,
    planName: false,
  };
  const host = start({ stores: { displayPreferences: prefs } }, () => goLimits(NOW));
  host.render("slot:sidebar");
  await host.flush();
  assert.equal(host.contributions["slot:quota-titlebar"], undefined);
  assert.deepEqual(Object.keys(host.contributions).filter((key) => key.startsWith("titlebar:")), []);
  for (const [key, spec] of Object.entries(host.contributions)) {
    assert.notEqual(spec.at, "titlebar.end", key);
    assert.notEqual(spec.alwaysInTitlebar, true, key);
  }
});

test("a denied usage.view falls back to the usage report", async () => {
  const host = start();
  const commands = host.ctx.GetService("Commands");
  const layout = host.ctx.GetService("Layout");
  const popover = host.ctx.GetService("Popover");
  const opened = [];
  let closed = 0;
  layout.OpenSettings = (id) => opened.push(id);
  popover.Close = () => {
    closed += 1;
  };
  commands.Run = () => {
    throw new Error('Commands.Run: plugin "go-usage" may only run its own commands (denied "usage.view")');
  };
  const tree = host.render("popover:quota", { data: {} });
  byKey(tree, "gu-quota-details").onPress();
  assert.equal(closed, 1);
  assert.deepEqual(opened, ["report"]);

  const panelHost = start();
  const panelLayout = panelHost.ctx.GetService("Layout");
  const panelOpened = [];
  panelLayout.OpenSettings = (id) => panelOpened.push(id);
  panelHost.ctx.GetService("Commands").Run = commands.Run;
  await panelHost.settle("panel:usage");
  byKey(panelHost.tree, "gu-panel-details").onPress();
  assert.deepEqual(panelOpened, ["report"]);
});

test("usage.view runs unchanged when the host allows it", () => {
  const host = start();
  const commands = host.ctx.GetService("Commands");
  const layout = host.ctx.GetService("Layout");
  const opened = [];
  let ran = 0;
  layout.OpenSettings = (id) => opened.push(id);
  commands.Run = (id) => {
    ran += 1;
    assert.equal(id, "usage.view");
    return true;
  };
  const tree = host.render("popover:quota", { data: {} });
  byKey(tree, "gu-quota-details").onPress();
  assert.equal(ran, 1);
  assert.deepEqual(opened, []);
});

test("a false usage.view falls back to the usage report", () => {
  const host = start();
  const layout = host.ctx.GetService("Layout");
  const opened = [];
  layout.OpenSettings = (id) => opened.push(id);
  host.ctx.GetService("Commands").Run = () => false;
  const tree = host.render("popover:quota", { data: {} });
  byKey(tree, "gu-quota-details").onPress();
  assert.deepEqual(opened, ["report"]);
});

function reportHost(answer) {
  const host = start(undefined, () => answer);
  host.server = async (url) => {
    if (url.startsWith(LIMITS)) {
      return { ok: true, status: 200, json: answer };
    }
    if (url.includes("session/stats")) {
      return { ok: true, json: { data: { steps: 1, sessions: 1, prompts: 1, activeDays: 1, models: [], tools: { mode: "none" } } } };
    }
    return { ok: false, status: 500 };
  };
  host.resources = {
    "/api/model": { status: "ready", generation: 1, json: { data: [] } },
    "/api/provider": { status: "ready", generation: 1, json: { data: [] } },
  };
  const urls = [];
  host.ctx.GetService("System").OpenExternal = (url) => urls.push(url);
  return { host, urls };
}

const REPORT_ANSWER = {
  data: {
    ...goLimits(NOW).data,
    workspace: { id: "w", name: "Workspace", usageURL: "https://console.example/usage" },
  },
};

test("usage.view runs unchanged from the report when the host allows it", async () => {
  const { host, urls } = reportHost(REPORT_ANSWER);
  let ran = 0;
  host.ctx.GetService("Commands").Run = (id) => {
    ran += 1;
    assert.equal(id, "usage.view");
    return true;
  };
  await host.settle("page:report");
  findKey(host.tree, "gu-open-builtin").onPress();
  assert.equal(ran, 1);
  assert.deepEqual(urls, []);
});

test("a false usage.view from the report falls back to the Console page", async () => {
  const { host, urls } = reportHost(REPORT_ANSWER);
  let ran = 0;
  host.ctx.GetService("Commands").Run = () => {
    ran += 1;
    return false;
  };
  await host.settle("page:report");
  findKey(host.tree, "gu-open-builtin").onPress();
  assert.equal(ran, 1);
  assert.deepEqual(urls, ["https://console.example/usage"]);
});

test("a denied usage.view from the report opens the Console page when there is one", async () => {
  const answer = {
    data: {
      ...goLimits(NOW).data,
      workspace: { id: "w", name: "Workspace", usageURL: "https://console.example/usage" },
    },
  };
  const host = start(undefined, () => answer);
  host.server = async (url) => {
    if (url.startsWith(LIMITS)) {
      return { ok: true, status: 200, json: answer };
    }
    if (url.includes("session/stats")) {
      return { ok: true, json: { data: { steps: 1, sessions: 1, prompts: 1, activeDays: 1, models: [], tools: { mode: "none" } } } };
    }
    return { ok: false, status: 500 };
  };
  host.resources = {
    "/api/model": { status: "ready", generation: 1, json: { data: [] } },
    "/api/provider": { status: "ready", generation: 1, json: { data: [] } },
  };
  const urls = [];
  host.ctx.GetService("System").OpenExternal = (url) => urls.push(url);
  host.ctx.GetService("Commands").Run = () => {
    throw new Error('Commands.Run: denied "usage.view"');
  };
  await host.settle("page:report");
  findKey(host.tree, "gu-open-builtin").onPress();
  assert.deepEqual(urls, ["https://console.example/usage"]);
});

test("a denied usage.view from the report with no Console page does not throw", async () => {
  const host = start(undefined, () => goLimits(NOW));
  host.server = async (url) => {
    if (url.startsWith(LIMITS)) {
      return { ok: true, status: 200, json: goLimits(NOW) };
    }
    if (url.includes("session/stats")) {
      return { ok: true, json: { data: { steps: 1, sessions: 1, prompts: 1, activeDays: 1, models: [], tools: { mode: "none" } } } };
    }
    return { ok: false, status: 500 };
  };
  host.resources = {
    "/api/model": { status: "ready", generation: 1, json: { data: [] } },
    "/api/provider": { status: "ready", generation: 1, json: { data: [] } },
  };
  const urls = [];
  host.ctx.GetService("System").OpenExternal = (url) => urls.push(url);
  host.ctx.GetService("Commands").Run = () => {
    throw new Error("Commands.Run: denied usage.view");
  };
  await host.settle("page:report");
  assert.doesNotThrow(() => findKey(host.tree, "gu-open-builtin").onPress());
  assert.deepEqual(urls, []);
});
