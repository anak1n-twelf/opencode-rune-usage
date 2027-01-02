// Fallback for Go limits when the server answers `data: null` for an active OpenCode API key.
//
// Rune's `/api/experimental/usage/limits` requires `credential.metadata.orgID`; key credentials carry empty
// metadata, so it returns null even though Console budgets and Go usage accept the key. This reads the active
// OpenCode key in memory through the local server, finds the workspace id in the provider config headers, and
// calls only opencode.ai's Go/Console endpoints. The key is never saved, logged or put in a reading.

const Plan = require("./plan");

const GO_USAGE_URL = "https://opencode.ai/zen/go/v1/usage";
const BUDGETS_URL = "https://opencode.ai/console/api/policies/current-budgets";
const CONSOLE_URL = "https://opencode.ai/console";
const TIMEOUT = 20;
const WINDOWS = ["rolling", "weekly", "monthly"];
const BUDGET_SCOPES = ["each", "combined"];
const BUDGET_PERS = ["set", "model"];
const BUDGET_COVERAGES = ["all", "models"];
const MAX_BUDGETS = 100;
const MAX_MODELS = 100;
const MAX_VENDORS = 100;
const MAX_STRING = 256;
const MAX_TIME_STRING = 64;
const MAX_BODY_CHARS = 1_000_000;

function isTable(value) {
  return typeof value === "object" && value !== null;
}

function finite(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

// Non-empty bounded string, so pathological upstream entries do not get copied into the plugin state.
function shortString(value) {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_STRING ? value : undefined;
}

function instant(value) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value !== "string" || value.length > MAX_TIME_STRING) {
    return undefined;
  }
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : undefined;
}

function body(answer) {
  if (!isTable(answer)) {
    return undefined;
  }
  if (answer.json !== undefined) {
    return answer.json;
  }
  if (typeof answer.text === "string" && answer.text !== "") {
    if (answer.text.length > MAX_BODY_CHARS) {
      return undefined;
    }
    try {
      return JSON.parse(answer.text);
    } catch (err) {
      return undefined;
    }
  }
  return undefined;
}

function failure(status) {
  if (status === 0) {
    return "network";
  }
  if (status === 401) {
    return "unauthorized";
  }
  if (status === 403) {
    return "forbidden";
  }
  return String(status ?? 0);
}

async function request(http, url, headers) {
  let answer;
  try {
    answer = await http.FetchAsync({ url: url, headers: headers, timeout: TIMEOUT });
  } catch (err) {
    return { ok: false, status: 0, json: undefined };
  }
  const status = answer && typeof answer.status === "number" ? answer.status : 0;
  const json = body(answer);
  if (!answer || answer.ok !== true) {
    return { ok: false, status: status, json: json };
  }
  return { ok: true, status: status, json: json };
}

const M = {};
M.GO_USAGE_URL = GO_USAGE_URL;
M.BUDGETS_URL = BUDGETS_URL;
M.MAX_BUDGETS = MAX_BUDGETS;
M.MAX_MODELS = MAX_MODELS;
M.MAX_VENDORS = MAX_VENDORS;
M.MAX_STRING = MAX_STRING;

// `GET /zen/go/v1/usage` as the schema's `go` object. Undefined unless all three windows are valid.
M.go = function go(json) {
  const usage = isTable(json) ? json.usage : undefined;
  if (!isTable(usage)) {
    return undefined;
  }
  const out = {};
  for (const key of WINDOWS) {
    const raw = usage[key];
    if (!isTable(raw)) {
      return undefined;
    }
    if (raw.status !== "ok" && raw.status !== "rate-limited") {
      return undefined;
    }
    const percent = finite(raw.percent);
    const resetsAt = instant(raw.resetsAt);
    if (percent === undefined || resetsAt === undefined) {
      return undefined;
    }
    out[key] = {
      percent: Math.min(100, Math.max(0, percent)),
      limited: raw.status === "rate-limited",
      resetsAt: resetsAt,
    };
  }
  return out;
};

// `GET /console/api/policies/current-budgets` as the schema's `budgets` array. Undefined unless the answer is
// a bounded list; malformed entries are skipped and optional fields stay omitted. Arrays and strings are capped
// so a pathological upstream answer cannot blow the plugin's memory budget.
M.budgets = function budgets(json) {
  if (!Array.isArray(json) || json.length > MAX_BUDGETS) {
    return undefined;
  }
  const out = [];
  for (const raw of json) {
    if (!isTable(raw)) {
      continue;
    }
    const id = shortString(raw.ruleID);
    const limit = finite(raw.limitDollars);
    const spent = finite(raw.spentDollars);
    const resetsAt = instant(raw.resetsAt);
    if (id === undefined || limit === undefined || spent === undefined || resetsAt === undefined) {
      continue;
    }
    if (!BUDGET_SCOPES.includes(raw.scope) || !BUDGET_PERS.includes(raw.per) || !BUDGET_COVERAGES.includes(raw.coverage)) {
      continue;
    }
    const models = [];
    if (Array.isArray(raw.models)) {
      for (const model of raw.models.slice(0, MAX_MODELS)) {
        if (!isTable(model)) {
          continue;
        }
        const providerID = shortString(model.providerID);
        const modelID = shortString(model.modelID);
        const name = shortString(model.name);
        if (providerID === undefined || modelID === undefined || name === undefined) {
          continue;
        }
        const item = { providerID: providerID, modelID: modelID, name: name };
        const modelSpent = finite(model.spentDollars);
        if (modelSpent !== undefined) {
          item.spent = modelSpent;
        }
        models.push(item);
      }
    }
    const vendors = [];
    if (Array.isArray(raw.vendors)) {
      for (const vendor of raw.vendors.slice(0, MAX_VENDORS)) {
        const name = typeof vendor === "string" ? shortString(vendor) : isTable(vendor) ? shortString(vendor.name) : undefined;
        if (name !== undefined) {
          vendors.push(name);
        }
      }
    }
    const budget = {
      id: id,
      limit: limit,
      spent: spent,
      scope: raw.scope,
      per: raw.per,
      coverage: raw.coverage,
      models: models,
      vendors: vendors,
      picked: raw.picked === true,
      shared: raw.shared === true,
      resetsAt: resetsAt,
    };
    const inputPriceAtLeast = finite(raw.inputPriceAtLeast);
    if (inputPriceAtLeast !== undefined) {
      budget.inputPriceAtLeast = inputPriceAtLeast;
    }
    out.push(budget);
  }
  return out;
};

// `UsageLimits.Info` from the parts. Without a workspace id the reading stays partial (workspace omitted; Go
// windows and/or budgets still usable by the plugin's consumers).
M.info = function info(orgID, go, budgets) {
  const out = {};
  const id = Plan.validOrgID(orgID);
  if (id !== undefined) {
    out.workspace = {
      id: id,
      usageURL: CONSOLE_URL + "/" + encodeURIComponent(id) + "/activity/overview",
    };
  }
  if (go !== undefined) {
    out.go = go;
  }
  if (budgets !== undefined) {
    out.budgets = budgets;
  }
  return out;
};

// Reads the fallback for `dir`. Returns:
// - `{ applicable: false }` when there is no active OpenCode API key (or the local server did not list it):
//   the caller keeps the server's null reading.
// - `{ applicable: true, ok: true, info }` when the opencode.ai answers were mapped.
// - `{ applicable: true, ok: false, error, status }` when an upstream call failed; the caller backs off.
M.read = async function read(server, http, dir) {
  if (!http) {
    return { applicable: false };
  }
  let credentials;
  try {
    credentials = await server.RequestAsync("GET", "/api/credential");
  } catch (err) {
    return { applicable: false };
  }
  if (!credentials || !credentials.ok) {
    return { applicable: false };
  }
  const cred = Plan.keyCredential(credentials.json);
  if (!cred) {
    return { applicable: false };
  }
  const key = cred.value.key;
  if (!Plan.validKey(key)) {
    return { applicable: true, ok: false, error: "invalid", status: 0 };
  }
  const meta = cred.value.metadata && typeof cred.value.metadata === "object" ? cred.value.metadata : {};
  let rawOrgID = typeof meta.orgID === "string" && meta.orgID !== "" ? meta.orgID : undefined;
  let providerPath = "/api/provider";
  if (typeof dir === "string" && dir !== "") {
    providerPath += "?location%5Bdirectory%5D=" + server.EncodeUri(dir);
  }
  try {
    const providers = await server.RequestAsync("GET", providerPath);
    if (providers && providers.ok) {
      const fromProvider = Plan.rawOrgID(providers.json);
      if (fromProvider !== undefined) {
        rawOrgID = fromProvider;
      }
    }
  } catch (err) {
    // Use the metadata orgID if there is one.
  }
  let orgID;
  if (rawOrgID !== undefined && rawOrgID.trim() !== "") {
    orgID = Plan.validOrgID(rawOrgID);
    if (orgID === undefined) {
      return { applicable: true, ok: false, error: "invalid", status: 0 };
    }
  }

  // Both URLs are fixed https://opencode.ai endpoints, so the org header is only sent there. Rune's Http
  // service exposes no redirect cap; ureq strips Authorization on redirects but not custom org headers (low risk).
  const authorization = "Bearer " + key;
  const goHeaders = { Authorization: authorization, Accept: "application/json" };
  if (orgID !== undefined) {
    goHeaders["x-opencode-org-id"] = orgID;
  }
  const budgetsHeaders = { Authorization: authorization, Accept: "application/json" };
  if (orgID !== undefined) {
    budgetsHeaders["x-org-id"] = orgID;
  }
  const answers = await Promise.all([
    request(http, GO_USAGE_URL, goHeaders),
    request(http, BUDGETS_URL, budgetsHeaders),
  ]);
  const goAnswer = answers[0];
  const budgetsAnswer = answers[1];

  // Match Rune core: a 403 from budgets means the key has no budgets; a 401 Unauthorized body means the
  // Console session is signed out (the whole reading is null). Any other budgets failure is an error when the
  // workspace is known; without a workspace id, budgets are optional so Go windows alone can still be shown.
  let budgets;
  let budgetError;
  if (budgetsAnswer.status === 403) {
    budgets = [];
  } else if (
    budgetsAnswer.status === 401 &&
    isTable(budgetsAnswer.json) &&
    budgetsAnswer.json._tag === "Unauthorized"
  ) {
    return { applicable: true, ok: true, info: null };
  } else if (!budgetsAnswer.ok) {
    budgetError = { error: failure(budgetsAnswer.status), status: budgetsAnswer.status };
  } else {
    budgets = M.budgets(budgetsAnswer.json);
    if (budgets === undefined) {
      budgetError = { error: "invalid", status: budgetsAnswer.status };
    }
  }
  if (budgetError && orgID !== undefined) {
    return { applicable: true, ok: false, error: budgetError.error, status: budgetError.status };
  }

  // Match Rune core: a 403 from Go means the workspace has no Go allowance (go omitted), while budgets stay.
  let go;
  if (goAnswer.ok) {
    go = M.go(goAnswer.json);
    if (go === undefined) {
      return { applicable: true, ok: false, error: "invalid", status: goAnswer.status };
    }
  } else if (goAnswer.status !== 403) {
    return { applicable: true, ok: false, error: failure(goAnswer.status), status: goAnswer.status };
  }
  if (go === undefined && budgets === undefined) {
    if (budgetError) {
      return { applicable: true, ok: false, error: budgetError.error, status: budgetError.status };
    }
    return { applicable: true, ok: false, error: "invalid", status: goAnswer.status };
  }
  return { applicable: true, ok: true, info: M.info(orgID, go, budgets) };
};

module.exports = M;
