// The OpenCode Go plan name: Go, Go Plus or Go Teams. The server's usage limits payload carries only the
// meters, so the product comes from the Console account the workspace is signed in to
// (`GET /api/go/status`). The token is the OpenCode account already stored by the server (OAuth access
// token or API key): read once per refresh through the server, sent only to opencode.ai, never saved
// or logged. A failure keeps the last known name, and Go when there is none. `/api/credential` lists
// every stored credential, so the lookup only runs when `enabled()` says the user turned the plan
// name on (off by default); otherwise the label stays Go and nothing is read.

const Plan = {};

Plan.LABELS = Object.freeze({ go: "Go", "go-plus": "Go Plus", "go-teams": "Go Teams" });

Plan.labelFor = function labelFor(product) {
  if (typeof product === "string" && Object.prototype.hasOwnProperty.call(Plan.LABELS, product)) {
    return Plan.LABELS[product];
  }
  return "Go";
};

// The body of /api/go/status (object or JSON text), or undefined when it isn't the expected product payload.
Plan.parseStatus = function parseStatus(raw) {
  let info = raw;
  if (typeof raw === "string") {
    try {
      info = JSON.parse(raw);
    } catch (err) {
      return undefined;
    }
  }
  if (!info || typeof info !== "object" || typeof info.product !== "string") {
    return undefined;
  }
  const term = typeof info.termEndsAt === "string" ? Date.parse(info.termEndsAt) : Number.NaN;
  return {
    product: info.product,
    label: Plan.labelFor(info.product),
    termEndsAt: Number.isFinite(term) ? term : undefined,
  };
};

// The Console server from the credential metadata, only when it is an https opencode.ai host.
Plan.consoleBase = function consoleBase(meta) {
  const raw = meta && typeof meta.server === "string" && meta.server !== "" ? meta.server : "https://opencode.ai/console";
  const trimmed = raw.replace(/\/+$/, "");
  let url;
  try {
    url = new URL(trimmed);
  } catch (err) {
    return undefined;
  }
  if (url.protocol !== "https:") {
    return undefined;
  }
  if (url.hostname !== "opencode.ai" && !url.hostname.endsWith(".opencode.ai")) {
    return undefined;
  }
  if (url.hostname === "console.opencode.ai") {
    return "https://opencode.ai/console";
  }
  return trimmed;
};

function payloadList(payload) {
  return Array.isArray(payload) ? payload : payload && Array.isArray(payload.data) ? payload.data : [];
}

const TOKEN_RE = /^[\x21-\x7E]+$/;
const ORGID_RE = /^[A-Za-z0-9._-]+$/;
const CONTROL_RE = /[\x00-\x1F\x7F]/;
const MAX_TOKEN = 4096;
const MAX_ORGID = 256;

// A credential secret must be a short printable-ASCII token: no whitespace, controls or CR/LF in a header.
Plan.validKey = function validKey(value) {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_TOKEN && TOKEN_RE.test(value);
};

// A workspace id from headers or metadata: trimmed, bounded token chars, never control characters.
Plan.validOrgID = function validOrgID(value) {
  if (typeof value !== "string" || value.length > MAX_ORGID * 2 || CONTROL_RE.test(value)) {
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_ORGID || !ORGID_RE.test(trimmed)) {
    return undefined;
  }
  return trimmed;
};

// The secret an OpenCode credential carries: an OAuth access token or an API key, when present.
Plan.token = function token(cred) {
  const value = cred && typeof cred === "object" ? cred.value : undefined;
  if (!value || typeof value !== "object") {
    return undefined;
  }
  if (value.type === "oauth" && typeof value.access === "string" && value.access !== "") {
    return value.access;
  }
  if (value.type === "key" && typeof value.key === "string" && value.key !== "") {
    return value.key;
  }
  return undefined;
};

// The active OpenCode account connection from /api/credential's list (OAuth or API key).
Plan.credential = function credential(payload) {
  return payloadList(payload).find(
    (c) => c && c.integrationID === "opencode" && c.active === true && Plan.token(c) !== undefined,
  );
};

// The active OpenCode API key connection, if there is one. Key credentials carry no metadata.orgID.
Plan.keyCredential = function keyCredential(payload) {
  return payloadList(payload).find(
    (c) =>
      c &&
      c.integrationID === "opencode" &&
      c.active === true &&
      c.value &&
      c.value.type === "key" &&
      typeof c.value.key === "string" &&
      c.value.key !== "",
  );
};

// The raw `x-opencode-org-id` value from the provider config headers, before validation.
Plan.rawOrgID = function rawOrgID(payload) {
  for (const provider of payloadList(payload)) {
    if (!provider || typeof provider !== "object") {
      continue;
    }
    if (provider.id !== "opencode" && provider.id !== "opencode-go" && provider.integrationID !== "opencode") {
      continue;
    }
    const headers = provider.headers && typeof provider.headers === "object" ? provider.headers : undefined;
    if (!headers) {
      continue;
    }
    for (const [name, value] of Object.entries(headers)) {
      if (
        name.toLowerCase() === "x-opencode-org-id" &&
        typeof value === "string" &&
        value.trim() !== ""
      ) {
        return value;
      }
    }
  }
  return undefined;
};

// The workspace id OpenCode puts in the provider config headers (`x-opencode-org-id`).
Plan.orgID = function orgID(payload) {
  return Plan.validOrgID(Plan.rawOrgID(payload));
};

Plan.new = function create(ctx, enabled, directory) {
  const server = ctx.GetService("Server");
  const http = ctx.GetService("Http");
  const system = ctx.GetService("System");
  const changed = ctx.CreateSignal();
  let label = "Go";
  let product = undefined;
  let termEndsAt = undefined;
  let updatedAt = 0;
  let loading = false;
  let disposed = false;
  const self = {};
  self.changed = changed;

  self.label = function currentLabel() {
    return label;
  };

  self.product = function currentProduct() {
    return product;
  };

  self.info = function info() {
    return { label: label, product: product, termEndsAt: termEndsAt, updatedAt: updatedAt === 0 ? undefined : updatedAt };
  };

  function on() {
    return typeof enabled !== "function" || enabled() !== false;
  }

  function reset() {
    if (label === "Go" && product === undefined && termEndsAt === undefined) {
      return;
    }
    label = "Go";
    product = undefined;
    termEndsAt = undefined;
    updatedAt = 0;
    changed.Fire();
  }

  async function read() {
    if (!on()) {
      reset();
      return;
    }
    if (loading || disposed) {
      return;
    }
    loading = true;
    try {
      const res = await server.RequestAsync("GET", "/api/credential");
      if (disposed || !res || !res.ok) {
        return;
      }
      const cred = Plan.credential(res.json);
      if (!cred) {
        return;
      }
      const token = Plan.token(cred);
      if (token === undefined || !Plan.validKey(token)) {
        return;
      }
      const meta = cred.value.metadata && typeof cred.value.metadata === "object" ? cred.value.metadata : {};
      const base = Plan.consoleBase(meta);
      if (base === undefined) {
        return;
      }
      let orgID = Plan.validOrgID(meta.orgID);
      if (orgID === undefined) {
        // API keys carry no metadata.orgID; the provider config headers name the workspace.
        let providerPath = "/api/provider";
        let dir;
        if (typeof directory === "function") {
          try {
            dir = directory();
          } catch (err) {
            dir = undefined;
          }
        } else if (typeof directory === "string") {
          dir = directory;
        }
        if (typeof dir === "string" && dir !== "") {
          const encode = typeof server.EncodeUri === "function" ? server.EncodeUri.bind(server) : encodeURIComponent;
          providerPath += "?location%5Bdirectory%5D=" + encode(dir);
        }
        try {
          const providers = await server.RequestAsync("GET", providerPath);
          if (disposed) {
            return;
          }
          if (providers && providers.ok) {
            orgID = Plan.orgID(providers.json);
          }
        } catch (err) {
          // Keep going without the workspace header.
        }
      }
      const headers = { Authorization: "Bearer " + token, Accept: "application/json" };
      if (orgID !== undefined) {
        headers["x-org-id"] = orgID;
      }
      const answer = await http.FetchAsync({ url: base + "/api/go/status", headers: headers, timeout: 20 });
      if (disposed || !answer || !answer.ok) {
        return;
      }
      const parsed = Plan.parseStatus(answer.json !== undefined ? answer.json : answer.text);
      if (!parsed) {
        return;
      }
      const before = label + "|" + String(product) + "|" + String(termEndsAt);
      label = parsed.label;
      product = parsed.product;
      termEndsAt = parsed.termEndsAt;
      updatedAt = system.Now();
      if (before !== label + "|" + String(product) + "|" + String(termEndsAt)) {
        changed.Fire();
      }
    } catch (err) {
      // Keep the last known name; Go is the fallback.
    } finally {
      loading = false;
    }
  }

  self.refresh = async function refresh() {
    await read();
  };

  // The plan rarely changes, so once at start and every 30 minutes is enough; read() does nothing
  // while the plan name is off.
  task.spawn(async () => {
    await read();
    while (!disposed) {
      await task.wait(1800);
      if (!disposed) {
        await read();
      }
    }
  });

  ctx.Disposing.Connect(() => {
    disposed = true;
  });

  return self;
};

module.exports = Plan;
