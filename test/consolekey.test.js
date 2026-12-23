"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { newHost, plugin } = require("./support/host");
const consoleLib = plugin("console.js");

const CSV = "day,user_id,provider,model,requests\n2026-12-21,u,opencode,m,3\n";

function start(options) {
  const host = newHost(options);
  host.run = async () => ({ ok: true, stdout: "oc_sk_old" });
  host.fetch = async () => ({ ok: true, status: 200, text: CSV });
  return { host, con: consoleLib.new(host.ctx) };
}
const old = () => ({ stores: { "console-key": "cipher" } });

test("a key saved by an earlier version moves to the credential store", async () => {
  const { host, con } = start(old());
  assert.equal(con.connected(), true);
  assert.equal((await con.export("7d")).ok, true);
  assert.equal(host.fetches[0].headers.Authorization, "Bearer oc_sk_old");
  assert.equal(host.secrets.get("console-key"), "oc_sk_old");
  assert.equal(host.stores["console-key"].Get(), "");
  assert.equal(con.connected(), true);
  // The next run needs no child process, and no store holds the key.
  const stores = Object.fromEntries(Object.entries(host.stores).map(([name, s]) => [name, s.Get()]));
  assert.doesNotMatch(JSON.stringify(stores), /oc_sk_old|cipher/);
  const next = start({ stores, secrets: host.secrets });
  assert.equal((await next.con.export("7d")).ok, true);
  assert.equal(next.host.runs.length, 0);
});

test("the old copy stays, and works, when the new one cannot be written or read back", async () => {
  for (const spoil of [(h) => (h.refuse = true), (h) => (h.secretsUp = false), (h) => (h.secrets.get = () => undefined)]) {
    const { host, con } = start(old());
    spoil(host);
    assert.equal((await con.export("7d")).ok, true);
    assert.equal(host.stores["console-key"].Get(), "cipher");
    assert.equal(con.connected(), true);
  }
});

test("disconnecting while a key moves leaves no key behind", async () => {
  const { host, con } = start(old());
  let unlock;
  host.run = () => new Promise((resolve) => (unlock = resolve));
  const reading = con.export("7d");
  await host.flush();
  con.disconnect();
  unlock({ ok: true, stdout: "oc_sk_old" });
  assert.equal((await reading).error, "disconnected");
  await host.flush();
  assert.equal(host.secrets.size, 0);
  assert.equal(con.connected(), false);
  assert.equal(host.stores["console-link"].Get(), "");
});


test("an old encrypted copy beside a migrated key is cleared when the key is used", async () => {
  const { host, con } = start({ stores: { "console-link": "id0", "console-key": "cipher" }, secrets: new Map([["console-key", "oc_sk_saved"]]) });
  assert.equal((await con.export("7d")).ok, true);
  assert.equal(host.stores["console-key"].Get(), "");
  assert.equal(host.stores["console-link"].Get(), "id0");
});

test("connecting saves the key only in the credential store; without one, nothing is saved or sent", async () => {
  const { host, con } = start();
  assert.deepEqual(await con.connect(" oc_sk_new "), { ok: true });
  assert.equal(host.secrets.get("console-key"), "oc_sk_new");
  assert.equal(host.runs.length, 0);
  con.disconnect();
  await host.flush();
  assert.equal(host.secrets.size, 0);

  const none = start();
  none.host.secretsUp = false;
  assert.equal((await none.con.connect("oc_sk_new")).error, "insecure");
  assert.equal(none.host.fetches.length, 0);
});
