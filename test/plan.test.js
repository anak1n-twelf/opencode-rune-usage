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

test("credential picks the active OpenCode oauth connection only", () => {
  assert.equal(Plan.credential(CRED).value.access, "st-test");
  assert.equal(Plan.credential({ data: [{ integrationID: "opencode", value: { type: "key", key: "k" } }] }), undefined);
  assert.equal(Plan.credential({ data: [{ integrationID: "opencode", active: false, value: { type: "oauth", access: "x" } }] }), undefined);
  assert.equal(Plan.credential(undefined), undefined);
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
