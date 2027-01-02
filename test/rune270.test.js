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
