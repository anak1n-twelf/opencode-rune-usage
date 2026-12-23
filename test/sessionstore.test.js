"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { newHost, plugin } = require("./support/host");
const SS = plugin("sessionstats.js");

const step = (n) => ({ id: "m" + String(n).padStart(5, "0"), type: "assistant", tokens: { output: 10 }, time: { created: n * 1000, firstToken: n * 1000 + 100, streamed: n * 1000 + 500, completed: n * 1000 + 500 } });
const steps = (count) => Array.from({ length: count }, (_, i) => step(i + 1));

// Serves `host.list` (oldest first) newest first, in pages with a cursor.
function start() {
  const host = newHost();
  host.list = [];
  host.server = async (url) => {
    const query = new URL("http://x" + url).searchParams;
    const limit = Number(query.get("limit"));
    const from = Number(query.get("cursor") ?? 0);
    const all = [...host.list].reverse();
    return { ok: true, json: { data: all.slice(from, from + limit), cursor: { next: from + limit < all.length ? String(from + limit) : undefined } } };
  };
  const store = SS.newStore(host.ctx);
  return { host, store };
}

test("more messages between two reads than a tail holds", async () => {
  const { host, store } = start();
  host.list = steps(20);
  store.get("s", "a", 1);
  await host.advance(2000);
  assert.equal(store.get("s", "a", 1)[0].steps, 20);
  host.list = steps(99);
  store.get("s", "a", 2);
  await host.advance(2000);
  assert.equal(store.get("s", "a", 2)[0].steps, 99);
});

test("a first read that fails halfway counts nothing, then everything", async () => {
  const { host, store } = start();
  host.list = steps(450);
  const serve = host.server;
  host.server = async (url) => (url.includes("cursor") ? { ok: false } : serve(url));
  store.get("s", "a", 1);
  await host.advance(100);
  assert.equal(store.get("s", "a", 1)[0], undefined);
  host.server = serve;
  await host.advance(20_000);
  assert.equal(store.get("s", "a", 1)[0].steps, 450);
});

test("undone messages leave the count", async () => {
  const { host, store } = start();
  host.list = steps(99);
  store.get("s", "a", 1);
  await host.advance(2000);
  for (const left of [90, 9, 0]) {
    host.list = steps(left);
    store.get("s", "a", 100 - left);
    await host.advance(2000);
    assert.equal(store.get("s", "a", 100 - left)[0].steps, left);
  }
});

test("the 51st session keeps its statistics", async () => {
  const { host, store } = start();
  host.list = steps(3);
  for (let i = 1; i <= 52; i++) {
    store.get("s", "id" + i, 1);
    await host.advance(10);
    assert.equal(store.get("s", "id" + i, 1)[0]?.steps, 3, "session " + i);
  }
});

test("a session that moves all the time is read at a calm pace", async () => {
  const { host, store } = start();
  host.list = steps(5);
  let version = 1;
  const serve = host.server;
  host.server = async (url) => {
    version += 1; // moved while we read
    return serve(url);
  };
  store.get("s", "a", version);
  for (let i = 0; i < 30; i++) {
    await host.advance(100);
    store.get("s", "a", version);
  }
  assert.ok(host.requests.length <= 4, "reads in 3 s: " + host.requests.length);
});
