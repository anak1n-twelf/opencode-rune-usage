"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { newHost, plugin } = require("./support/host");
const SS = plugin("sessionstats.js");

const step = (n) => ({ id: "m" + String(n).padStart(5, "0"), type: "assistant", tokens: { output: 10 }, time: { created: n * 1000, firstToken: n * 1000 + 100, streamed: n * 1000 + 500, completed: n * 1000 + 560 } });
const user = (n) => ({ id: "u" + String(n).padStart(5, "0"), type: "user", time: { created: n * 1000 - 1 } });
const steps = (count) => Array.from({ length: count }, (_, i) => step(i + 1));

// Serves `host.list` (oldest first) newest first, in pages with a cursor.
function start(options) {
  const host = newHost(options);
  host.list = [];
  host.sessions = {};
  host.server = async (url) => {
    const query = new URL("http://x" + url).searchParams;
    const limit = Number(query.get("limit"));
    const from = Number(query.get("cursor") ?? 0);
    const type = query.get("type");
    const all = host.list.filter((m) => !type || m.type === type).reverse();
    return { ok: true, json: { data: all.slice(from, from + limit), cursor: { next: from + limit < all.length ? String(from + limit) : undefined } } };
  };
  const store = SS.newStore(host.ctx);
  const show = (id) => store.get((host.sessions[id] = host.sessions[id] ?? { id, serverId: "s", busy: false, updated: 1 }));
  const send = (type, data) => host.send("session." + type, { sessionID: "a", ...data }, "s");
  return { host, store, show, send };
}

// One step as the server tells it: 1 s to the first token, 2 s of answer, 0.5 s of tools.
async function live(host, send, id, output) {
  send("step.started", { assistantMessageID: id, started: host.now });
  await host.advance(1000);
  send("step.first-token", { assistantMessageID: id });
  await host.advance(2000);
  send("step.streamed", { assistantMessageID: id });
  await host.advance(500);
  send("step.ended", { assistantMessageID: id, tokens: { output, reasoning: 0 } });
}

test("a turn is counted from the events, and no message is read", async () => {
  const { host, show, send } = start();
  host.list = [user(1), step(1), { id: "i1", type: "idle", time: { created: 2000 } }];
  show("a");
  await host.advance(3000);
  assert.equal(show("a")[0].steps, 1);
  const reads = host.requests.length;
  send("inbox.delivered", { inboxID: "u2" });
  await live(host, send, "x1", 200);
  await live(host, send, "x2", 100);
  send("execution.succeeded", {});
  const [stats, turn] = show("a");
  assert.equal(stats.steps, 3);
  assert.equal(stats.turns, 2);
  assert.equal(stats.toolMs, 60 + 1000);
  assert.equal(turn.recentTps, 50);
  assert.equal(turn.turnTps, 75);
  assert.equal(turn.outputTokens, 300);
  await host.advance(60_000);
  show("a");
  // Only whether what was delivered is one of the app's notes.
  assert.deepEqual(host.requests.slice(reads).filter((url) => !url.includes("type=synthetic")), []);
});

test("a note of the app's own starts no turn", async () => {
  const { host, show, send } = start();
  host.list = [user(1), step(1), { id: "n1", type: "synthetic", time: { created: 5000 } }];
  show("a");
  await host.advance(3000);
  host.list.push({ id: "n2", type: "synthetic", time: { created: 6000 } });
  send("inbox.delivered", { inboxID: "n2" });
  await live(host, send, "x1", 200);
  assert.equal(show("a")[0].turns, 1);
});

test("events that arrive while the history is read are not lost", async () => {
  const { host, show, send } = start();
  host.list = [user(1), ...steps(30)];
  show("a");
  await host.flush();
  await live(host, send, "x1", 200);
  await host.advance(5000);
  assert.equal(show("a")[0].steps, 31);
});

test("a step whose start was missed, or a lost connection, is filled by a read", async () => {
  const { host, show, send } = start();
  host.list = steps(20);
  show("a");
  await host.advance(3000);
  host.list = steps(60);
  send("step.ended", { assistantMessageID: step(60).id, tokens: { output: 10 } });
  show("a");
  await host.advance(5000);
  assert.equal(show("a")[0].steps, 60);
  host.list = steps(75);
  host.connected.Fire(true);
  show("a");
  await host.advance(5000);
  assert.equal(show("a")[0].steps, 75);
});

test("a session nothing happened to is not read again after a restart", async () => {
  const first = start();
  first.host.list = Array.from({ length: 400 }, (_, i) => [user(i + 1), step(i + 1)]).flat();
  first.show("a");
  await first.host.advance(20_000);
  const before = first.show("a");
  assert.equal(before[0].steps, 400);
  assert.equal(before[0].turns, 400);

  const second = start({ sessionStores: first.host.sessionStores });
  const after = second.show("a");
  await second.host.advance(5000);
  assert.deepEqual(after[0], before[0]);
  assert.deepEqual(after[1], before[1]);
  assert.equal(second.host.requests.length, 0);

  // Something happened while the app was closed: only the end is read.
  const third = start({ sessionStores: first.host.sessionStores });
  third.host.list = [...first.host.list, user(401), step(401), step(402)];
  third.host.sessions.a = { id: "a", serverId: "s", busy: false, updated: 2 };
  third.show("a");
  await third.host.advance(5000);
  assert.equal(third.show("a")[0].steps, 402);
  assert.equal(third.show("a")[0].turns, 401);
  assert.ok(third.host.requests.length <= 4, "reads: " + third.host.requests.length);
});

test("a first read that fails halfway counts nothing, then everything", async () => {
  const { host, show } = start();
  host.list = steps(450);
  const serve = host.server;
  host.server = async (url) => (url.includes("cursor") ? { ok: false } : serve(url));
  show("a");
  await host.advance(1000);
  assert.equal(show("a")[0], undefined);
  host.server = serve;
  await host.advance(30_000);
  assert.equal(show("a")[0].steps, 450);
});

test("undone messages leave the count", async () => {
  const { host, show, send } = start();
  host.list = steps(99);
  show("a");
  await host.advance(5000);
  for (const left of [90, 9, 0]) {
    host.list = steps(left);
    send("revert.committed", { to: "m" });
    show("a");
    await host.advance(5000);
    assert.equal(show("a")[0].steps, left);
  }
});

test("the 51st session keeps its statistics", async () => {
  const { host, show } = start();
  host.list = steps(3);
  for (let i = 1; i <= 52; i++) {
    show("id" + i);
    await host.advance(100);
    assert.equal(show("id" + i)[0]?.steps, 3, "session " + i);
  }
});

test("a chat full of screenshots is read a little at a time, and given back", async () => {
  const { host, show } = start();
  const shot = "data:image/png;base64," + "A".repeat(3 * 1024 * 1024);
  const heavy = (n) => ({ ...step(n), content: [{ type: "tool", state: { content: [{ type: "file", uri: shot }] } }] });
  // The newest are light, so the page has grown by the time it meets the heavy ones.
  host.list = [...Array.from({ length: 12 }, (_, i) => heavy(i + 1)), ...Array.from({ length: 30 }, (_, i) => step(i + 13))];
  show("a");
  show("b");
  await host.advance(5000);
  assert.equal(show("a")[0].steps, 42);
  assert.equal(show("b")[0].steps, 42);
  // Two bytes a character, 64 MB for the whole plugin.
  assert.ok(host.peak * 2 < 56 * 1024 * 1024, "held at once: " + host.peak);
  assert.equal(host.pages.size, 0);
});

test("only real files are cut out of a message", () => {
  const quoted = JSON.stringify({ a: 'say "data:' + "x".repeat(3000) + '" now', b: "data:" + "y".repeat(3000), c: 1 });
  const slim = JSON.parse(SS.withoutFiles(quoted));
  assert.equal(slim.b, "");
  assert.equal(slim.c, 1);
  assert.ok(slim.a.length > 3000);
});