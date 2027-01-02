"use strict";

// A stand-in for the Rune host: services, signals, `ui.*` as plain nodes, `view.Memo`, and a clock the test moves.

const Module = require("node:module");
const path = require("node:path");

let made = 0; // ui nodes built
const ui = new Proxy({}, {
  get: (_, type) => (...args) => {
    made += 1;
    return { type: String(type), args: args };
  },
});
const load = Module._load;
Module._load = function (request, ...rest) {
  if (request === "@opencode/ui") {
    return ui;
  }
  if (request === "@opencode/plugin") {
    return { defineWindow: (setup) => setup };
  }
  return load.call(this, request, ...rest);
};

const flush = async () => {
  for (let i = 0; i < 12; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

exports.newHost = function newHost(options) {
  const o = options ?? {};
  const host = {
    now: o.now ?? Date.parse("2026-12-22T12:00:00Z"),
    date: o.date,
    fired: 0,
    offsets: 0,
    requests: [],
    runs: [],
    fetches: [],
    released: [],
    contributions: {},
    stores: {},
    secrets: o.secrets ?? new Map(),
    secretsUp: true,
    dataFiles: o.dataFiles,
    locale: "en",
    resources: {},
    pages: new Map(), // reads the host holds for the plugin
    sessionStores: o.sessionStores ?? {},
    route: o.route !== undefined ? o.route : { kind: "home", directory: undefined },
    composerDirectory: o.composerDirectory ?? "",
    peak: 0, // the most characters they held at once
    // What the server, a child process and the network answer.
    server: async () => ({ ok: false, status: 500 }),
    run: async () => ({ ok: false, stdout: "" }),
    fetch: async () => ({ ok: false, status: 0 }),
  };
  let timers = [];
  const later = (ms, fn) => {
    timers.push({ at: host.now + ms, fn: fn });
  };
  global.task = {
    spawn: (fn) => {
      fn();
    },
    defer: (fn) => {
      setImmediate(fn);
    },
    delay: (seconds, fn) => later(seconds * 1000, fn),
    wait: (seconds) => new Promise((resolve) => later(seconds * 1000, resolve)),
  };
  // Moves the clock, running what falls due on the way.
  host.advance = async (ms) => {
    const end = host.now + ms;
    await flush();
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      if (timers.length === 0 || timers[0].at > end) {
        break;
      }
      const timer = timers.shift();
      host.now = Math.max(host.now, timer.at);
      timer.fn();
      await flush();
    }
    host.now = end;
  };

  function signal() {
    let version = 0;
    const handlers = [];
    return {
      Fire: (...args) => {
        version += 1;
        host.fired += 1;
        handlers.forEach((fn) => fn(...args));
      },
      Version: () => version,
      Connect: (fn) => handlers.push(fn),
    };
  }
  const value = (name, initial) => {
    if (!host.stores[name]) {
      const changed = signal();
      let current = o.stores && name in o.stores ? o.stores[name] : initial;
      host.stores[name] = {
        Get: () => current,
        Set: (next) => {
          if (JSON.stringify(next) !== JSON.stringify(current)) {
            current = next;
            changed.Fire(next);
          }
        },
        Version: changed.Version,
        Changed: changed,
      };
    }
    return host.stores[name];
  };
  let ids = 0;
  const visibility = signal();
  host.visibility = visibility;
  host.routeChanged = signal();
  host.setRoute = (route) => {
    host.route = route;
    host.routeChanged.Fire(route);
  };
  const app = {
    Platform: "windows",
    VisibilityChanged: visibility,
    Route: () => host.route,
    RouteChanged: host.routeChanged,
  };
  if (host.dataFiles) {
    const files = host.dataFiles;
    app.ReadDataFileAsync = async (name) => (name in files ? { ok: true, content: files[name] } : { ok: false, status: 404 });
    app.WriteDataFileAsync = async (name, text) => {
      files[name] = String(text);
      return { ok: true };
    };
  }
  // Events from the server.
  const listeners = [];
  host.connected = signal();
  host.routedChanged = signal();
  host.send = (type, data, serverId) => {
    for (const [prefix, fn] of listeners) {
      if (type.startsWith(prefix)) {
        fn({ type, data, serverId: serverId ?? "local" });
      }
    }
  };
  const services = {
    Sessions: { Routed: () => host.routed, Get: (id) => (host.sessions ?? {})[id], RoutedChanged: host.routedChanged },
    Composer: { Model: () => undefined, Directory: () => host.composerDirectory },
    System: {
      Now: () => host.now,
      UtcOffset: () => {
        host.offsets += 1;
        return 0;
      },
      RandomId: () => "id" + (ids += 1),
      OpenExternal: () => {},
    },
    Popover: { Toggle: () => {}, Close: () => {} },
    Layout: { Narrow: () => false, OpenSettings: () => {}, TogglePanel: () => {}, OpenPanel: () => {}, PanelState: () => "closed" },
    Commands: { Run: () => true },
    Store: {
      Value: value,
      SessionValue: (name, initial) => ({
        Get: (id) => host.sessionStores[name + "\n" + id] ?? initial,
        Set: (id, next) => {
          host.sessionStores[name + "\n" + id] = next;
        },
      }),
    },
    Theme: { Resolve: () => "#112233FF", IsDark: () => true, Current: () => ({ id: "t" }) },
    Images: {
      FromSvg: (svg) => ({ svg: svg }),
      Release: (image) => host.released.push(image),
    },
    I18n: {
      T: (key, args) => (args ? key + JSON.stringify(args) : key),
      Locale: () => ({ id: host.locale }),
      Number: (n) => String(n),
      Date: (ms, style) => (host.date ? host.date(ms, style) : style + " " + new Date(ms).toISOString()),
    },
    App: app,
    Server: {
      EncodeUri: encodeURIComponent,
      Connected: host.connected,
      OnEvent: (prefix) => ({
        Connect: (fn) => listeners.push([prefix, fn]),
      }),
      RequestAsync: (method, url) => {
        host.requests.push(url);
        return host.server(url);
      },
      Resource: (url, version, items) => {
        if (items !== true) {
          return host.resources[url.split("?")[0]] ?? { status: "loading", generation: 0 };
        }
        // As the host: one copy of each answer, kept until it is given back.
        const key = url + "\n" + version;
        if (!host.pages.has(key)) {
          host.requests.push(url);
          host.pages.set(key, { status: "loading", generation: 0 });
          host.server(url).then((res) => {
            if (!host.pages.has(key)) {
              return;
            }
            const { data, ...rest } = res.json ?? {};
            host.pages.set(key, res.ok
              ? { status: "ready", generation: 1, json: rest, items: data.map((m) => ({ id: m.id, kind: m.type, created: m.time?.created, text: JSON.stringify(m) })) }
              : { status: "error", error: "no", generation: 0 });
            host.peak = Math.max(host.peak, [...host.pages.values()].reduce((n, p) => n + (p.items ?? []).reduce((k, m) => k + m.text.length, 0), 0));
          });
        }
        return host.pages.get(key);
      },
      Invalidate: (prefix) => {
        for (const key of [...host.pages.keys()]) {
          if (key.startsWith(prefix)) {
            host.pages.delete(key);
          }
        }
      },
    },
    Process: {
      RunAsync: (spec) => {
        host.runs.push(spec);
        return host.run(spec);
      },
    },
    Http: {
      FetchAsync: (request) => {
        host.fetches.push(request);
        return host.fetch(request);
      },
    },
    Secrets: {
      Available: () => host.secretsUp,
      GetAsync: async (key) => host.secrets.get(key) ?? null,
      SetAsync: async (key, text) => {
        if (host.refuse) {
          return false;
        }
        host.secrets.set(key, text);
        return true;
      },
      DeleteAsync: async (key) => host.secrets.delete(key),
    },
  };
  const add = (kind) => (spec) => {
    const key = kind + ":" + spec.id;
    host.contributions[key] = spec;
    return {
      Refresh: () => {},
      Withdraw: () => {
        if (host.contributions[key] === spec) {
          delete host.contributions[key];
        }
      },
    };
  };
  host.disposing = signal();
  host.ctx = {
    id: "go-usage",
    GetService: (name) => services[name],
    CreateSignal: signal,
    CreateEditor: () => ({ Text: () => host.typed ?? "", SetText: () => {} }),
    Disposing: host.disposing,
    AddSlot: add("slot"),
    AddPanel: add("panel"),
    AddPopover: add("popover"),
    AddCommand: add("command"),
    AddMenuItem: add("menu"),
    AddTitlebarItem: add("titlebar"),
    AddSettingsPage: add("page"),
  };

  // Draws `id` as the host does: a memo builds again only for another version.
  const memos = {};
  host.render = (id, props) => {
    const cache = (memos[id] = memos[id] ?? {});
    const view = {
      Memo: (key, version, build) => {
        if (!cache[key] || cache[key].version !== version) {
          const node = build();
          // The host gives a memo's root the memo's own key, over the one the plugin set.
          cache[key] = { version: version, node: node && node.type ? { type: node.type, args: [...node.args, { key: "js:go-usage:" + key }] } : node };
        }
        return cache[key].node;
      },
    };
    const before = made;
    const tree = host.contributions[id].render(view, props ?? {});
    host.built = made - before;
    return tree;
  };
  // Draws again for as long as something fires, as the host would; returns how often.
  host.settle = async (id, props, limit) => {
    let draws = 0;
    for (;;) {
      const before = host.fired;
      host.tree = host.render(id, props);
      draws += 1;
      await flush();
      if (host.fired === before || draws >= (limit ?? 100)) {
        return draws;
      }
    }
  };
  host.flush = flush;
  return host;
};

// Every node of a tree, depth first.
const nodes = (exports.nodes = function nodes(tree) {
  if (Array.isArray(tree)) {
    return tree.flatMap(nodes);
  }
  return tree && tree.type ? [tree, ...tree.args.flatMap((arg) => (Array.isArray(arg) ? nodes(arg) : []))] : [];
});
exports.texts = (tree) => nodes(tree).filter((n) => n.type === "text").map((n) => n.args[0]);
exports.props = (node) => Object.assign({}, ...node.args.filter((a) => a && typeof a === "object" && !Array.isArray(a) && !a.type));
exports.byKey = (tree, key) => nodes(tree).map(exports.props).find((p) => p.key === key);
exports.plugin = (file) => require(path.join(__dirname, "../..", file));
