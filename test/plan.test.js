const test = require("node:test");
const assert = require("node:assert/strict");
const Plan = require("../plan");

const CRED = {
  data: [
    { integrationID: "openrouter", active: true, value: { type: "key", key: "sk-x" } },
    {
      integrationID: "opencode",
      active: true,
      value: { type: "oauth", access: "st-test", metadata: { server: "https://opencode.ai/console", orgID: "wrk_1" } },
    },
  ],
};

test("product labels", () => {
  assert.equal(Plan.labelFor("go-plus"), "Go Plus");
  assert.equal(Plan.labelFor("go-teams"), "Go Teams");
  assert.equal(Plan.labelFor("go"), "Go");
  assert.equal(Plan.labelFor("other"), "Go");
  assert.equal(Plan.labelFor(undefined), "Go");
});

test("parseStatus takes the product and renewal from the Console status", () => {
  const status = Plan.parseStatus(JSON.stringify({ product: "go-plus", termEndsAt: "2027-01-23T15:27:23.000Z" }));
  assert.equal(status.label, "Go Plus");
  assert.equal(status.product, "go-plus");
  assert.equal(status.termEndsAt, Date.parse("2027-01-23T15:27:23.000Z"));
  assert.equal(Plan.parseStatus({ product: "go-teams" }).label, "Go Teams");
  assert.equal(Plan.parseStatus("not json"), undefined);
  assert.equal(Plan.parseStatus({}), undefined);
});

test("console base only allows https opencode.ai hosts", () => {
  assert.equal(Plan.consoleBase({ server: "https://opencode.ai/console/" }), "https://opencode.ai/console");
  assert.equal(Plan.consoleBase({}), "https://opencode.ai/console");
  assert.equal(Plan.consoleBase({ server: "https://console.opencode.ai" }), "https://opencode.ai/console");
  assert.equal(Plan.consoleBase({ server: "http://opencode.ai/console" }), undefined);
  assert.equal(Plan.consoleBase({ server: "https://evil.example/console" }), undefined);
  assert.equal(Plan.consoleBase({ server: "https://opencode.ai.evil.example" }), undefined);
});

test("credential picks the active OpenCode connection, OAuth or API key", () => {
  assert.equal(Plan.credential(CRED).value.access, "st-test");
  assert.equal(Plan.credential({ data: [{ integrationID: "opencode", active: true, value: { type: "key", key: "k" } }] }).value.key, "k");
  assert.equal(Plan.credential({ data: [{ integrationID: "opencode", active: false, value: { type: "key", key: "k" } }] }), undefined);
  assert.equal(Plan.credential({ data: [{ integrationID: "opencode-go", active: true, value: { type: "key", key: "k" } }] }), undefined);
  assert.equal(Plan.credential({ data: [{ integrationID: "opencode", active: true, value: { type: "key", key: "" } }] }), undefined);
  assert.equal(Plan.credential({ data: [{ integrationID: "opencode", active: false, value: { type: "oauth", access: "x" } }] }), undefined);
  assert.equal(Plan.credential({ data: [{ integrationID: "opencode", value: { type: "key", key: "k" } }] }), undefined);
  assert.equal(Plan.credential(undefined), undefined);
});

test("keyCredential picks only an active OpenCode API key", () => {
  const key = { integrationID: "opencode", active: true, value: { type: "key", key: "k" } };
  assert.equal(Plan.keyCredential({ data: [key] }).value.key, "k");
  assert.equal(Plan.keyCredential(CRED), undefined);
  assert.equal(Plan.keyCredential({ data: [{ ...key, active: false }] }), undefined);
  assert.equal(Plan.keyCredential({ data: [{ ...key, active: undefined }] }), undefined);
  assert.equal(Plan.keyCredential({ data: [{ ...key, integrationID: "opencode-go" }] }), undefined);
});

test("orgID is read from the OpenCode provider headers", () => {
  const payload = {
    data: [
      { id: "openrouter", headers: { "x-opencode-org-id": "wrong" } },
      { id: "opencode", integrationID: "opencode", headers: { "X-OpenCode-Org-ID": " wrk_1 " } },
    ],
  };
  assert.equal(Plan.orgID(payload), "wrk_1");
  assert.equal(Plan.orgID({ data: [{ id: "opencode", headers: {} }] }), undefined);
  assert.equal(Plan.orgID(undefined), undefined);
  assert.equal(Plan.orgID({ data: [{ id: "opencode", headers: { "x-opencode-org-id": "wrk_1\r\nX-Evil: 1" } }] }), undefined);
  assert.equal(Plan.orgID({ data: [{ id: "opencode", headers: { "x-opencode-org-id": "wrk bad" } }] }), undefined);
  assert.equal(Plan.validOrgID(" wrk_1 "), "wrk_1");
  assert.equal(Plan.validOrgID("wrk_1\u0000"), undefined);
  assert.equal(Plan.validKey("oc_key"), true);
  assert.equal(Plan.validKey("oc_key\r\nX-Evil: 1"), false);
  assert.equal(Plan.validKey("has space"), false);
});

test("the plan is read from the Console and announced once", async () => {
  const requests = [];
  const fetches = [];
  let fire = 0;
  const signal = () => ({ Version: () => 0, Fire: () => { fire += 1; } });
  global.task = { spawn: () => {}, wait: () => new Promise(() => {}) };
  const ctx = {
    GetService: (name) => {
      if (name === "Server") {
        return {
          RequestAsync: async (method, path) => {
            requests.push(method + " " + path);
            return { ok: true, status: 200, json: CRED };
          },
        };
      }
      if (name === "Http") {
        return {
          FetchAsync: async (req) => {
            fetches.push(req);
            return { ok: true, status: 200, text: JSON.stringify({ product: "go-plus", termEndsAt: "2027-01-23T15:27:23.000Z" }) };
          },
        };
      }
      if (name === "System") {
        return { Now: () => 1000 };
      }
      throw new Error("unexpected " + name);
    },
    CreateSignal: signal,
    Disposing: { Connect: () => {} },
  };
  const plan = Plan.new(ctx);
  assert.equal(plan.label(), "Go");
  await plan.refresh();
  assert.equal(plan.label(), "Go Plus");
  assert.equal(plan.product(), "go-plus");
  assert.equal(plan.info().termEndsAt, Date.parse("2027-01-23T15:27:23.000Z"));
  assert.deepEqual(requests, ["GET /api/credential"]);
  assert.equal(fetches.length, 1);
  assert.equal(fetches[0].url, "https://opencode.ai/console/api/go/status");
  assert.equal(fetches[0].headers.Authorization, "Bearer st-test");
  assert.equal(fetches[0].headers["x-org-id"], "wrk_1");
  assert.equal(fire, 1);
});

test("the plan is read with an active OpenCode API key", async () => {
  const key = "oc_test_secret_key";
  const requests = [];
  const fetches = [];
  const signal = () => ({ Version: () => 0, Fire: () => {} });
  global.task = { spawn: () => {}, wait: () => new Promise(() => {}) };
  const ctx = {
    GetService: (name) => {
      if (name === "Server") {
        return {
          EncodeUri: encodeURIComponent,
          RequestAsync: async (method, path) => {
            requests.push(method + " " + path);
            if (path === "/api/credential") {
              return {
                ok: true,
                status: 200,
                json: {
                  data: [
                    { integrationID: "opencode", active: true, value: { type: "key", key: key, metadata: {} } },
                  ],
                },
              };
            }
            if (path.startsWith("/api/provider")) {
              return {
                ok: true,
                status: 200,
                json: { data: [{ id: "opencode", integrationID: "opencode", headers: { "x-opencode-org-id": "wrk_key" } }] },
              };
            }
            return { ok: false, status: 404 };
          },
        };
      }
      if (name === "Http") {
        return {
          FetchAsync: async (req) => {
            fetches.push(req);
            return { ok: true, status: 200, text: JSON.stringify({ product: "go-teams", termEndsAt: "2027-01-23T15:27:23.000Z" }) };
          },
        };
      }
      if (name === "System") {
        return { Now: () => 1000 };
      }
      throw new Error("unexpected " + name);
    },
    CreateSignal: signal,
    Disposing: { Connect: () => {} },
  };
  const plan = Plan.new(ctx, undefined, () => "/repo dir");
  await plan.refresh();
  assert.equal(plan.label(), "Go Teams");
  assert.equal(plan.product(), "go-teams");
  assert.deepEqual(requests, [
    "GET /api/credential",
    "GET /api/provider?location%5Bdirectory%5D=" + encodeURIComponent("/repo dir"),
  ]);
  assert.equal(fetches.length, 1);
  assert.equal(fetches[0].url, "https://opencode.ai/console/api/go/status");
  assert.equal(fetches[0].headers.Authorization, "Bearer " + key);
  assert.equal(fetches[0].headers["x-org-id"], "wrk_key");
  assert.ok(!JSON.stringify(plan.info()).includes(key));
});

test("plan headers reject control characters in keys or metadata orgIDs", async () => {
  const key = "oc_test_secret_key";
  const fetches = [];
  const requests = [];
  const signal = () => ({ Version: () => 0, Fire: () => {} });
  global.task = { spawn: () => {}, wait: () => new Promise(() => {}) };
  const makeCtx = (cred) => ({
    GetService: (name) => {
      if (name === "Server") {
        return {
          RequestAsync: async (method, path) => {
            requests.push(path);
            if (path === "/api/credential") {
              return { ok: true, status: 200, json: { data: [cred] } };
            }
            return { ok: false, status: 500 };
          },
        };
      }
      if (name === "Http") {
        return {
          FetchAsync: async (req) => {
            fetches.push(req);
            return { ok: true, status: 200, json: { product: "go-plus" } };
          },
        };
      }
      if (name === "System") {
        return { Now: () => 1000 };
      }
      throw new Error("unexpected " + name);
    },
    CreateSignal: signal,
    Disposing: { Connect: () => {} },
  });

  const badKey = Plan.new(makeCtx({ integrationID: "opencode", active: true, value: { type: "key", key: "oc\r\nX-Evil: 1", metadata: {} } }));
  await badKey.refresh();
  assert.equal(badKey.label(), "Go");
  assert.equal(fetches.length, 0);

  const badOrg = Plan.new(
    makeCtx({ integrationID: "opencode", active: true, value: { type: "key", key: key, metadata: { orgID: "wrk_1\r\nX-Evil: 1" } } }),
  );
  await badOrg.refresh();
  assert.equal(badOrg.label(), "Go Plus");
  assert.equal(fetches.length, 1);
  assert.equal(fetches[0].headers.Authorization, "Bearer " + key);
  assert.equal(fetches[0].headers["x-org-id"], undefined);
});

test("an API key plan read still works when the provider headers are unavailable", async () => {
  const key = "oc_test_secret_key";
  const fetches = [];
  const signal = () => ({ Version: () => 0, Fire: () => {} });
  global.task = { spawn: () => {}, wait: () => new Promise(() => {}) };
  const ctx = {
    GetService: (name) => {
      if (name === "Server") {
        return {
          RequestAsync: async (method, path) => {
            if (path === "/api/credential") {
              return { ok: true, status: 200, json: { data: [{ integrationID: "opencode", active: true, value: { type: "key", key: key, metadata: {} } }] } };
            }
            return { ok: false, status: 500 };
          },
        };
      }
      if (name === "Http") {
        return {
          FetchAsync: async (req) => {
            fetches.push(req);
            return { ok: true, status: 200, json: { product: "go-plus" } };
          },
        };
      }
      if (name === "System") {
        return { Now: () => 1000 };
      }
      throw new Error("unexpected " + name);
    },
    CreateSignal: signal,
    Disposing: { Connect: () => {} },
  };
  const plan = Plan.new(ctx);
  await plan.refresh();
  assert.equal(plan.label(), "Go Plus");
  assert.equal(fetches.length, 1);
  assert.equal(fetches[0].headers.Authorization, "Bearer " + key);
  assert.equal(fetches[0].headers["x-org-id"], undefined);
});

test("nothing is read while the plan name option is off", async () => {
  let requests = 0;
  let fetches = 0;
  const signal = () => ({ Version: () => 0, Fire: () => {} });
  global.task = { spawn: () => {}, wait: () => new Promise(() => {}) };
  const ctx = {
    GetService: (name) => {
      if (name === "Server") {
        return {
          RequestAsync: async () => {
            requests += 1;
            return { ok: true, status: 200, json: CRED };
          },
        };
      }
      if (name === "Http") {
        return {
          FetchAsync: async () => {
            fetches += 1;
            return { ok: true, status: 200, text: JSON.stringify({ product: "go-teams" }) };
          },
        };
      }
      if (name === "System") {
        return { Now: () => 1000 };
      }
      throw new Error("unexpected " + name);
    },
    CreateSignal: signal,
    Disposing: { Connect: () => {} },
  };
  let on = false;
  const plan = Plan.new(ctx, () => on);
  await plan.refresh();
  assert.equal(plan.label(), "Go");
  assert.equal(requests, 0);
  assert.equal(fetches, 0);
  on = true;
  await plan.refresh();
  assert.equal(plan.label(), "Go Teams");
  assert.equal(requests, 1);
  assert.equal(fetches, 1);
  on = false;
  await plan.refresh();
  assert.equal(plan.label(), "Go");
  assert.equal(plan.info().updatedAt, undefined);
});
