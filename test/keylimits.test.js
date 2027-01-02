"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { newHost, texts, byKey, plugin } = require("./support/host");
const limitsLib = require("../limits");
const KeyLimits = require("../keylimits");
const model = require("../model");

const NOW = Date.parse("2026-12-22T12:00:00Z");
const DIR = "/repo";
const KEY = "oc_test_secret_key";
const ORG = "wrk_test";
const LIMITS = "/api/experimental/usage/limits";

function goPayload(now) {
  return {
    usage: {
      rolling: { status: "ok", percent: 7, resetsAt: new Date(now + 3_600_000).toISOString() },
      weekly: { status: "rate-limited", percent: 100, resetsAt: new Date(now + 7 * 86_400_000).toISOString() },
      monthly: { status: "ok", percent: 82, resetsAt: new Date(now + 30 * 86_400_000).toISOString() },
    },
  };
}

function budgetsPayload(now) {
  return [
    {
      policyID: "policy_1",
      ruleID: "rule_1",
      limitDollars: 25,
      period: "month",
      scope: "combined",
      per: "set",
      spentDollars: 4.5,
      modelCount: 1,
      coverage: "models",
      models: [{ providerID: "opencode", modelID: "m1", name: "Model One", spentDollars: 2 }],
      vendors: [{ id: "v1", name: "Vendor One" }],
      inputPriceAtLeast: 0.5,
      picked: true,
      shared: true,
      resetsAt: new Date(now + 10 * 86_400_000).toISOString(),
    },
  ];
}

const keyCred = (key = KEY, active = true) => ({
  id: "cred_1",
  integrationID: "opencode",
  label: "OpenCode Console",
  active: active,
  value: { type: "key", key: key, metadata: {} },
});

const providers = (org = ORG) => [
  { id: "opencode", integrationID: "opencode", headers: org ? { "x-opencode-org-id": org } : {} },
];

function serverWith(options) {
  const o = options ?? {};
  const creds = o.creds !== undefined ? o.creds : [keyCred()];
  const providersAnswer = o.providers !== undefined ? o.providers : providers(o.org === undefined ? ORG : o.org);
  const limitsData = o.limitsData === undefined ? null : o.limitsData;
  return async (url) => {
    if (url.startsWith(LIMITS)) {
      return { ok: true, status: 200, json: { location: { directory: DIR }, data: limitsData } };
    }
    if (url === "/api/credential") {
      if (o.credentialsError) {
        throw new Error("server down");
      }
      return { ok: true, status: 200, json: { data: creds } };
    }
    if (url.startsWith("/api/provider")) {
      if (providersAnswer === "error") {
        return { ok: false, status: 500, error: "server" };
      }
      return { ok: true, status: 200, json: { location: { directory: DIR }, data: providersAnswer } };
    }
    return { ok: false, status: 404, error: "notfound" };
  };
}

function fetchWith(options) {
  const o = options ?? {};
  return async (req) => {
    if (req.url === KeyLimits.GO_USAGE_URL) {
      if (o.go === "network") {
        throw new Error("offline " + KEY);
      }
      if (o.goStatus !== undefined) {
        return { ok: false, status: o.goStatus };
      }
      return { ok: true, status: 200, json: o.goBody !== undefined ? o.goBody : goPayload(NOW) };
    }
    if (req.url === KeyLimits.BUDGETS_URL) {
      if (o.budgets === "network") {
        throw new Error("offline " + KEY);
      }
      if (o.budgetsUnauthorized) {
        return { ok: false, status: 401, json: { _tag: "Unauthorized" } };
      }
      if (o.budgetsStatus !== undefined) {
        return { ok: false, status: o.budgetsStatus };
      }
      return { ok: true, status: 200, json: o.budgetsBody !== undefined ? o.budgetsBody : budgetsPayload(NOW) };
    }
    return { ok: false, status: 404 };
  };
}

test("maps Go windows and Console budgets to the limits shape", () => {
  const go = KeyLimits.go(goPayload(NOW));
  assert.deepEqual(go, {
    rolling: { percent: 7, limited: false, resetsAt: NOW + 3_600_000 },
    weekly: { percent: 100, limited: true, resetsAt: NOW + 7 * 86_400_000 },
    monthly: { percent: 82, limited: false, resetsAt: NOW + 30 * 86_400_000 },
  });
  assert.equal(KeyLimits.go({}), undefined);
  assert.equal(KeyLimits.go({ usage: { rolling: { status: "ok", percent: 5, resetsAt: "bad" } } }), undefined);
  const good = goPayload(NOW).usage;
  assert.equal(KeyLimits.go({ usage: { ...good, rolling: { ...good.rolling, status: "paused" } } }), undefined);
  assert.equal(KeyLimits.go({ usage: { ...good, weekly: { ...good.weekly, status: undefined } } }), undefined);

  const budgets = KeyLimits.budgets(budgetsPayload(NOW));
  assert.deepEqual(budgets, [
    {
      id: "rule_1",
      limit: 25,
      spent: 4.5,
      scope: "combined",
      per: "set",
      coverage: "models",
      models: [{ providerID: "opencode", modelID: "m1", name: "Model One", spent: 2 }],
      vendors: ["Vendor One"],
      inputPriceAtLeast: 0.5,
      picked: true,
      shared: true,
      resetsAt: NOW + 10 * 86_400_000,
    },
  ]);

  const minimal = KeyLimits.budgets([
    {
      ruleID: "rule_2",
      limitDollars: 0,
      spentDollars: 0,
      scope: "each",
      per: "model",
      coverage: "all",
      resetsAt: new Date(NOW).toISOString(),
    },
  ]);
  assert.deepEqual(minimal, [
    {
      id: "rule_2",
      limit: 0,
      spent: 0,
      scope: "each",
      per: "model",
      coverage: "all",
      models: [],
      vendors: [],
      picked: false,
      shared: false,
      resetsAt: NOW,
    },
  ]);
  assert.equal(KeyLimits.budgets({}), undefined);

  // Schema literal checks: unknown scope/per/coverage entries are skipped.
  const baseBudget = {
    ruleID: "rule_x",
    limitDollars: 1,
    spentDollars: 0,
    scope: "each",
    per: "set",
    coverage: "all",
    resetsAt: new Date(NOW).toISOString(),
  };
  assert.deepEqual(KeyLimits.budgets([{ ...baseBudget, scope: "workspace" }]), []);
  assert.deepEqual(KeyLimits.budgets([{ ...baseBudget, per: "workspace" }]), []);
  assert.deepEqual(KeyLimits.budgets([{ ...baseBudget, coverage: "nothing" }]), []);

  // Caps: bounded budgets, models, vendors and strings.
  assert.equal(KeyLimits.budgets(Array.from({ length: KeyLimits.MAX_BUDGETS + 1 }, () => baseBudget)), undefined);
  const bigBudget = {
    ...baseBudget,
    models: Array.from({ length: KeyLimits.MAX_MODELS + 5 }, (_, i) => ({
      providerID: "opencode",
      modelID: "m" + i,
      name: "Model " + i,
    })),
    vendors: Array.from({ length: KeyLimits.MAX_VENDORS + 5 }, (_, i) => "Vendor " + i),
  };
  const capped = KeyLimits.budgets([bigBudget])[0];
  assert.equal(capped.models.length, KeyLimits.MAX_MODELS);
  assert.equal(capped.vendors.length, KeyLimits.MAX_VENDORS);
  assert.deepEqual(KeyLimits.budgets([{ ...baseBudget, ruleID: "x".repeat(KeyLimits.MAX_STRING + 1) }]), []);
  assert.deepEqual(
    KeyLimits.budgets([
      { ...baseBudget, models: [{ providerID: "opencode", modelID: "m", name: "x".repeat(KeyLimits.MAX_STRING + 1) }] },
    ])[0].models,
    [],
  );
  assert.deepEqual(KeyLimits.budgets([{ ...baseBudget, vendors: ["x".repeat(KeyLimits.MAX_STRING + 1)] }])[0].vendors, []);
});

test("a null server reading falls back to the active OpenCode key", async () => {
  const host = newHost({ now: NOW });
  const limits = limitsLib.new(host.ctx);
  host.server = serverWith();
  const fetches = [];
  host.fetch = async (req) => {
    fetches.push(req);
    return fetchWith()(req);
  };
  await limits.refresh(DIR);
  const e = limits.peek(DIR);
  assert.equal(e.error, undefined);
  assert.equal(e.status, 200);
  assert.equal(e.loading, false);
  assert.equal(e.info.workspace.id, ORG);
  assert.equal(e.info.workspace.usageURL, "https://opencode.ai/console/" + ORG + "/activity/overview");
  assert.equal(e.info.go.rolling.percent, 7);
  assert.equal(e.info.go.weekly.limited, true);
  assert.equal(e.info.go.rolling.limited, false);
  assert.equal(e.info.go.monthly.resetsAt, NOW + 30 * 86_400_000);
  assert.equal(e.info.budgets.length, 1);
  assert.equal(e.info.budgets[0].id, "rule_1");
  assert.equal(e.info.budgets[0].limit, 25);
  assert.equal(e.info.budgets[0].spent, 4.5);
  assert.ok(!JSON.stringify(e).includes(KEY));

  const goRequest = fetches.find((req) => req.url === KeyLimits.GO_USAGE_URL);
  assert.equal(goRequest.headers.Authorization, "Bearer " + KEY);
  assert.equal(goRequest.headers["x-opencode-org-id"], ORG);
  const budgetsRequest = fetches.find((req) => req.url === KeyLimits.BUDGETS_URL);
  assert.equal(budgetsRequest.headers.Authorization, "Bearer " + KEY);
  assert.equal(budgetsRequest.headers["x-org-id"], ORG);
  assert.ok(host.requests.includes("/api/credential"));
  assert.ok(host.requests.includes("/api/provider?location%5Bdirectory%5D=" + encodeURIComponent(DIR)));
});

test("non-null server data is used and the key fallback is not called", async () => {
  const serverInfo = {
    workspace: { id: "wrk_server", usageURL: "https://opencode.ai/console/wrk_server/activity/overview" },
    go: {
      rolling: { percent: 12, limited: false, resetsAt: NOW + 5_000 },
      weekly: { percent: 34, limited: false, resetsAt: NOW + 6_000 },
      monthly: { percent: 56, limited: false, resetsAt: NOW + 7_000 },
    },
    budgets: [],
  };
  const host = newHost({ now: NOW });
  const limits = limitsLib.new(host.ctx);
  host.server = serverWith({ limitsData: serverInfo });
  let fetches = 0;
  host.fetch = async () => {
    fetches += 1;
    return { ok: true, status: 200, json: goPayload(NOW) };
  };
  await limits.refresh(DIR);
  const e = limits.peek(DIR);
  assert.deepEqual(e.info, serverInfo);
  assert.equal(e.error, undefined);
  assert.equal(fetches, 0);
  assert.ok(!host.requests.includes("/api/credential"));
});

test("an upstream 401 backs off without fabricating windows", async () => {
  const host = newHost({ now: NOW });
  const limits = limitsLib.new(host.ctx);
  host.server = serverWith();
  let fetches = 0;
  host.fetch = async (req) => {
    fetches += 1;
    return fetchWith({ goStatus: 401 })(req);
  };
  await limits.refresh(DIR);
  const e = limits.peek(DIR);
  assert.equal(e.info, undefined);
  assert.equal(e.error, "unauthorized");
  assert.equal(e.status, 401);
  assert.equal(e.errorAt, NOW);
  assert.equal(e.backoff, 60);
  assert.deepEqual(model.viewWindows(e.info, NOW), []);
  assert.ok(!JSON.stringify(e).includes(KEY));

  limits.want(DIR, limitsLib.SLOW);
  await host.advance(30_000);
  assert.equal(fetches, 2, "no retry before the 60 s backoff");
  limits.want(DIR, limitsLib.SLOW);
  await host.advance(35_000);
  assert.equal(fetches, 4, "one retry after the backoff");
  assert.equal(limits.peek(DIR).backoff, 120);
});

test("budgets 403 maps to empty budgets and keeps workspace and Go", async () => {
  const host = newHost({ now: NOW });
  const limits = limitsLib.new(host.ctx);
  host.server = serverWith();
  host.fetch = fetchWith({ budgetsStatus: 403 });
  await limits.refresh(DIR);
  const e = limits.peek(DIR);
  assert.equal(e.error, undefined);
  assert.equal(e.status, 200);
  assert.equal(e.info.workspace.id, ORG);
  assert.equal(e.info.go.rolling.percent, 7);
  assert.deepEqual(e.info.budgets, []);
});

test("Go 403 omits Go and keeps workspace and budgets", async () => {
  const host = newHost({ now: NOW });
  const limits = limitsLib.new(host.ctx);
  host.server = serverWith();
  host.fetch = fetchWith({ goStatus: 403 });
  await limits.refresh(DIR);
  const e = limits.peek(DIR);
  assert.equal(e.error, undefined);
  assert.equal(e.status, 200);
  assert.equal(e.info.workspace.id, ORG);
  assert.equal(e.info.go, undefined);
  assert.equal(e.info.budgets.length, 1);
  assert.equal(e.info.budgets[0].id, "rule_1");
});

test("both Go and budgets 403 keep workspace with empty budgets", async () => {
  const host = newHost({ now: NOW });
  const limits = limitsLib.new(host.ctx);
  host.server = serverWith();
  host.fetch = fetchWith({ goStatus: 403, budgetsStatus: 403 });
  await limits.refresh(DIR);
  const e = limits.peek(DIR);
  assert.equal(e.error, undefined);
  assert.equal(e.info.workspace.id, ORG);
  assert.equal(e.info.go, undefined);
  assert.deepEqual(e.info.budgets, []);
});

test("budgets 401 Unauthorized is treated as signed out", async () => {
  const host = newHost({ now: NOW });
  const limits = limitsLib.new(host.ctx);
  host.server = serverWith();
  host.fetch = fetchWith({ budgetsUnauthorized: true });
  await limits.refresh(DIR);
  const e = limits.peek(DIR);
  assert.equal(e.info, null);
  assert.equal(e.error, undefined);
  assert.equal(e.errorAt, undefined);
  assert.equal(e.backoff, undefined);
});

test("other budgets failures with a workspace still back off", async () => {
  const host = newHost({ now: NOW });
  const limits = limitsLib.new(host.ctx);
  host.server = serverWith();
  host.fetch = fetchWith({ budgetsStatus: 500 });
  await limits.refresh(DIR);
  const e = limits.peek(DIR);
  assert.equal(e.info, undefined);
  assert.equal(e.error, "500");
  assert.equal(e.status, 500);
  assert.equal(e.backoff, 60);
  assert.ok(!JSON.stringify(e).includes(KEY));
});

test("an upstream network error backs off and never leaks the key", async () => {
  const host = newHost({ now: NOW });
  const limits = limitsLib.new(host.ctx);
  host.server = serverWith();
  host.fetch = async (req) => {
    return fetchWith({ go: "network" })(req);
  };
  const logged = [];
  const original = { log: console.log, warn: console.warn, error: console.error };
  for (const name of ["log", "warn", "error"]) {
    console[name] = (...args) => {
      logged.push(args.map(String).join(" "));
    };
  }
  try {
    await limits.refresh(DIR);
  } finally {
    Object.assign(console, original);
  }
  const e = limits.peek(DIR);
  assert.equal(e.info, undefined);
  assert.equal(e.error, "network");
  assert.equal(e.status, 0);
  assert.equal(e.backoff, 60);
  assert.ok(!JSON.stringify(e).includes(KEY));
  assert.ok(!logged.join("\n").includes(KEY));
});

test("without an active OpenCode key the server null stays signed out", async () => {
  const host = newHost({ now: NOW });
  const limits = limitsLib.new(host.ctx);
  host.server = serverWith({
    creds: [
      { id: "c2", integrationID: "opencode", label: "Default", active: true, value: { type: "oauth", access: "st", metadata: { orgID: ORG } } },
      keyCred(KEY, false),
      { id: "c3", integrationID: "opencode-go", label: "OpenCode Go", active: true, value: { type: "key", key: "other", metadata: {} } },
    ],
  });
  let fetches = 0;
  host.fetch = async () => {
    fetches += 1;
    return { ok: true, status: 200, json: goPayload(NOW) };
  };
  await limits.refresh(DIR);
  const e = limits.peek(DIR);
  assert.equal(e.info, null);
  assert.equal(e.error, undefined);
  assert.equal(e.status, 200);
  assert.equal(fetches, 0);
  assert.ok(!host.requests.includes("/api/provider" + "?location%5Bdirectory%5D=" + encodeURIComponent(DIR)));
});

test("a missing credentials listing leaves the server null reading", async () => {
  const host = newHost({ now: NOW });
  const limits = limitsLib.new(host.ctx);
  host.server = serverWith({ credentialsError: true });
  let fetches = 0;
  host.fetch = async () => {
    fetches += 1;
    return { ok: true, status: 200, json: goPayload(NOW) };
  };
  await limits.refresh(DIR);
  const e = limits.peek(DIR);
  assert.equal(e.info, null);
  assert.equal(e.error, undefined);
  assert.equal(fetches, 0);
});

test("a non-ok credentials listing leaves the server null reading", async () => {
  const host = newHost({ now: NOW });
  const limits = limitsLib.new(host.ctx);
  host.server = async (url) => {
    if (url.startsWith(LIMITS)) {
      return { ok: true, status: 200, json: { data: null } };
    }
    if (url === "/api/credential") {
      return { ok: false, status: 500, error: "server" };
    }
    return { ok: false, status: 404 };
  };
  let fetches = 0;
  host.fetch = async () => {
    fetches += 1;
    return { ok: true, status: 200, json: goPayload(NOW) };
  };
  await limits.refresh(DIR);
  const e = limits.peek(DIR);
  assert.equal(e.info, null);
  assert.equal(e.error, undefined);
  assert.equal(fetches, 0);
});

test("without an org header, Go windows and budgets still work without x-org-id", async () => {
  const host = newHost({ now: NOW });
  const limits = limitsLib.new(host.ctx);
  host.server = serverWith({ providers: providers("") });
  const fetches = [];
  host.fetch = async (req) => {
    fetches.push(req);
    return fetchWith()(req);
  };
  await limits.refresh(DIR);
  const e = limits.peek(DIR);
  assert.equal(e.error, undefined);
  assert.equal(e.info.workspace, undefined);
  assert.equal(e.info.go.rolling.percent, 7);
  assert.equal(e.info.budgets.length, 1);
  assert.equal(fetches.length, 2);
  const goRequest = fetches.find((req) => req.url === KeyLimits.GO_USAGE_URL);
  const budgetsRequest = fetches.find((req) => req.url === KeyLimits.BUDGETS_URL);
  assert.equal(goRequest.headers["x-opencode-org-id"], undefined);
  assert.equal(budgetsRequest.headers["x-org-id"], undefined);
  assert.equal(budgetsRequest.headers.Authorization, "Bearer " + KEY);
  assert.deepEqual(
    model.viewWindows(e.info, NOW).map((w) => w.key),
    ["rolling", "weekly", "monthly"],
  );
});

test("without an org header a budgets failure still keeps Go windows", async () => {
  const host = newHost({ now: NOW });
  const limits = limitsLib.new(host.ctx);
  host.server = serverWith({ providers: providers("") });
  const fetches = [];
  host.fetch = async (req) => {
    fetches.push(req);
    return fetchWith({ budgetsStatus: 500 })(req);
  };
  await limits.refresh(DIR);
  const e = limits.peek(DIR);
  assert.equal(e.error, undefined);
  assert.equal(e.info.go.rolling.percent, 7);
  assert.equal(e.info.workspace, undefined);
  assert.equal(e.info.budgets, undefined);
  assert.equal(fetches.length, 2);
});

test("an unavailable provider list still uses the key and budgets without workspace", async () => {
  const host = newHost({ now: NOW });
  const limits = limitsLib.new(host.ctx);
  host.server = serverWith({ providers: "error" });
  const fetches = [];
  host.fetch = async (req) => {
    fetches.push(req);
    return fetchWith()(req);
  };
  await limits.refresh(DIR);
  const e = limits.peek(DIR);
  assert.equal(e.error, undefined);
  assert.equal(e.info.go.rolling.percent, 7);
  assert.equal(e.info.workspace, undefined);
  assert.equal(e.info.budgets.length, 1);
  assert.equal(fetches.length, 2);
});

test("control characters in the API key or orgID are rejected before any request", async () => {
  const badKey = newHost({ now: NOW });
  const keyLimits = limitsLib.new(badKey.ctx);
  badKey.server = serverWith({ creds: [keyCred("oc_key\r\nX-Evil: 1")] });
  let keyFetches = 0;
  badKey.fetch = async () => {
    keyFetches += 1;
    return { ok: true, status: 200, json: goPayload(NOW) };
  };
  await keyLimits.refresh(DIR);
  const keyEntry = keyLimits.peek(DIR);
  assert.equal(keyEntry.error, "invalid");
  assert.equal(keyEntry.status, 0);
  assert.equal(keyEntry.info, undefined);
  assert.equal(keyFetches, 0);
  assert.ok(!JSON.stringify(keyEntry).includes("X-Evil"));

  for (const badOrg of ["wrk_1\r\nX-Evil: 1", "wrk_1\nX-Evil: 1", "wrk bad", "wrk_1\u0000"]) {
    const host = newHost({ now: NOW });
    const limits = limitsLib.new(host.ctx);
    host.server = serverWith({ providers: providers(badOrg) });
    let fetches = 0;
    host.fetch = async () => {
      fetches += 1;
      return { ok: true, status: 200, json: goPayload(NOW) };
    };
    await limits.refresh(DIR);
    const e = limits.peek(DIR);
    assert.equal(e.error, "invalid", JSON.stringify(badOrg));
    assert.equal(e.status, 0);
    assert.equal(e.info, undefined);
    assert.equal(fetches, 0);
    assert.ok(!JSON.stringify(e).includes("X-Evil"));
  }

  const metaHost = newHost({ now: NOW });
  const metaLimits = limitsLib.new(metaHost.ctx);
  const cred = keyCred();
  cred.value.metadata = { orgID: "wrk_1\r\nX-Evil: 1" };
  metaHost.server = serverWith({ creds: [cred], providers: [] });
  let metaFetches = 0;
  metaHost.fetch = async () => {
    metaFetches += 1;
    return { ok: true, status: 200, json: goPayload(NOW) };
  };
  await metaLimits.refresh(DIR);
  const metaEntry = metaLimits.peek(DIR);
  assert.equal(metaEntry.error, "invalid");
  assert.equal(metaEntry.info, undefined);
  assert.equal(metaFetches, 0);
});

test("oversized or malformed upstream payloads are rejected without publishing data", async () => {
  const hugeBudgets = Array.from({ length: KeyLimits.MAX_BUDGETS + 1 }, () => ({
    ruleID: "r",
    limitDollars: 0,
    spentDollars: 0,
    scope: "each",
    per: "set",
    coverage: "all",
    resetsAt: new Date(NOW).toISOString(),
  }));
  const host = newHost({ now: NOW });
  const limits = limitsLib.new(host.ctx);
  host.server = serverWith();
  host.fetch = fetchWith({ budgetsBody: hugeBudgets });
  await limits.refresh(DIR);
  let e = limits.peek(DIR);
  assert.equal(e.error, "invalid");
  assert.equal(e.info, undefined);
  assert.equal(e.backoff, 60);

  const host2 = newHost({ now: NOW });
  const limits2 = limitsLib.new(host2.ctx);
  host2.server = serverWith();
  host2.fetch = async () => {
    return { ok: true, status: 200, text: "x".repeat(1_000_001) };
  };
  await limits2.refresh(DIR);
  e = limits2.peek(DIR);
  assert.equal(e.error, "invalid");
  assert.equal(e.info, undefined);
});

test("an unexpected fallback throw clears loading and records a safe error", async () => {
  const host = newHost({ now: NOW });
  const limits = limitsLib.new(host.ctx);
  host.server = serverWith();
  const original = KeyLimits.read;
  KeyLimits.read = async () => {
    throw new Error("boom " + KEY);
  };
  try {
    await limits.refresh(DIR);
  } finally {
    KeyLimits.read = original;
  }
  const e = limits.peek(DIR);
  assert.equal(e.loading, false);
  assert.equal(e.error, "invalid");
  assert.equal(e.info, undefined);
  assert.equal(e.backoff, 60);
  assert.ok(!JSON.stringify(e).includes(KEY));
});

test("disposing during the server limits read makes no fallback requests", async () => {
  const host = newHost({ now: NOW });
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  host.server = async (url) => {
    if (url.startsWith(LIMITS)) {
      await held;
      return { ok: true, status: 200, json: { data: null } };
    }
    throw new Error("unexpected " + url);
  };
  const limits = limitsLib.new(host.ctx);
  let fetches = 0;
  host.fetch = async () => {
    fetches += 1;
    return { ok: true, status: 200, json: goPayload(NOW) };
  };
  const reading = limits.refresh(DIR);
  await host.flush();
  host.disposing.Fire();
  release();
  await reading;
  assert.equal(host.requests.length, 1);
  assert.ok(host.requests[0].startsWith(LIMITS));
  assert.equal(fetches, 0);
  assert.equal(limits.peek(DIR).loading, false);
});

test("the quota surfaces draw from the key fallback", async () => {
  const host = newHost({ now: NOW, route: { kind: "session", directory: DIR } });
  host.routed = { id: "s1", directory: DIR };
  host.sessions = { s1: { id: "s1", providerId: "opencode-go" } };
  host.server = serverWith();
  host.fetch = fetchWith();
  plugin("init.js")(host.ctx);

  await host.settle("slot:sidebar", { directory: DIR });
  assert.ok(byKey(host.tree, "gu-sidebar-quota"), "sidebar quota block renders");

  const chip = host.render("slot:quota", { directory: DIR, sessionId: "s1" });
  assert.ok(byKey(chip, "gu-quota-s1"), "header quota chip renders");

  assert.ok(host.contributions["slot:quota-titlebar"], "the titlebar slot registers");
  const pill = host.render("slot:quota-titlebar", { directory: DIR });
  assert.ok(byKey(pill, "gu-quota-"), "titlebar pill renders");

  const panel = host.render("panel:usage", { directory: DIR });
  assert.ok(texts(panel).includes("window.rolling"), "panel Limits lists the Go windows");
  assert.ok(texts(panel).includes("window.weekly"));
  assert.ok(texts(panel).includes("window.monthly"));
  assert.ok(texts(panel).includes("section.budgets"), "panel Limits lists Console budgets");

  const stores = Object.fromEntries(Object.entries(host.stores).map(([name, store]) => [name, store.Get()]));
  assert.ok(!JSON.stringify(stores).includes(KEY), "no store keeps the key");
});
