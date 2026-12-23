"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { newHost, plugin } = require("./support/host");
const Scan = plugin("filescan.js");
const codex = plugin("codexusage.js");
const claudeCode = plugin("claudeusage.js");
const claude = plugin("claude.js");
const gpt = plugin("gpt.js");

const HOUR = 3_600_000;
const windows = { skip: process.platform !== "win32" };
const iso = (ms) => new Date(ms).toISOString();

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "go-usage-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function run(command, env, input) {
  return execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { env: { ...process.env, ...env }, input: input ?? "", encoding: "utf8" });
}
function write(file, lines, at) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.map((line) => JSON.stringify(line)).join("\n") + "\n");
  fs.utimesSync(file, at / 1000, at / 1000);
}
const sum = (rows) => rows.reduce((n, row) => n + row.usage.tokens.input, 0);
const sorted = (rows) => [...rows].sort((a, b) => a.at - b.at);

test("Codex: a later read plus the kept hours is what a full read gives, a resumed session included", windows, (t) => {
  const home = folder(t);
  const now = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
  let total = 0;
  const count = (at, input) => {
    total += input;
    return { timestamp: iso(at), type: "event_msg", payload: { type: "token_count", info: { total_token_usage: { input_tokens: total }, last_token_usage: { input_tokens: input, output_tokens: 1 } } } };
  };
  const context = { timestamp: iso(now - 50 * HOUR), type: "turn_context", payload: { model: "gpt-x" } };
  const early = [context, count(now - 50 * HOUR, 100), count(now - 5 * HOUR, 20)];
  const file = path.join(home, "sessions", "a.jsonl");
  write(file, early, now - 5 * HOUR);
  write(path.join(home, "sessions", "closed.jsonl"), [context, count(now - 40 * HOUR, 7)], now - 40 * HOUR);
  const kept = codex.parse(run(codex.script(""), { CODEX_HOME: home }));
  assert.equal(sum(kept), 127);
  write(file, [...early, count(now, 3)], now);
  const cut = Scan.cutAt(now - HOUR);
  const fresh = codex.parse(run(codex.script(Scan.hourName(cut)), { CODEX_HOME: home }));
  assert.equal(sum(fresh), 3);
  assert.equal(fresh[0].usage.model.id, "gpt-x");
  assert.deepEqual(sorted(Scan.merge(kept, fresh, cut, now)), sorted(codex.parse(run(codex.script(""), { CODEX_HOME: home }))));
});

test("Claude Code: a later read plus the kept hours is what a full read gives", windows, (t) => {
  const home = folder(t);
  const now = Math.floor(Date.now() / HOUR) * HOUR + 60_000;
  const line = (id, at, input, output, entrypoint) => ({ entrypoint: entrypoint ?? "cli", type: "assistant", message: { id: "msg_" + id, model: "claude-x", usage: { input_tokens: input, output_tokens: output } }, timestamp: iso(at) });
  const env = { USERPROFILE: home, CLAUDE_CONFIG_DIR: "" };
  const file = path.join(home, ".claude", "projects", "p", "a.jsonl");
  const early = [line("a", now - 30 * HOUR, 10, 1), line("a", now - 30 * HOUR, 10, 5), line("o", now - 30 * HOUR, 500, 5, "opencode")];
  write(file, early, now - 30 * HOUR);
  const kept = claudeCode.parse(run(claudeCode.script(""), env));
  assert.equal(sum(kept), 10);
  // Resumed: the session repeats what came before.
  write(path.join(home, ".claude", "projects", "p", "b.jsonl"), [...early, line("b", now, 4, 2)], now);
  const cut = Scan.cutAt(now - HOUR);
  const fresh = claudeCode.parse(run(claudeCode.script(Scan.hourName(cut)), env));
  assert.equal(sum(fresh), 4);
  assert.deepEqual(sorted(Scan.merge(kept, fresh, cut, now)), sorted(claudeCode.parse(run(claudeCode.script(""), env))));
});

test("whole the first time, on Refresh, for another folder and after some hours; else only what is new", async () => {
  const host = newHost();
  host.run = async () => ({ ok: true, stdout: "ok" });
  const scan = Scan.new(host.ctx, () => {}, (cut) => "cut:" + cut, () => [], 1);
  const ask = async (input, force) => {
    scan.want(input, force);
    await host.flush();
    return host.runs[host.runs.length - 1].args[3];
  };
  assert.equal(await ask("", false), "cut:");
  await ask("", false);
  assert.equal(host.runs.length, 1);
  host.now += 300_000;
  assert.equal(await ask("", false), "cut:2026-12-22T11");
  assert.equal(await ask("", true), "cut:");
  host.now += 300_000;
  assert.equal(await ask("D:/other", false), "cut:");
  host.now += 7 * HOUR;
  assert.equal(await ask("D:/other", false), "cut:");
  assert.throws(() => Scan.head("';calc;'"));
});

test("a Claude Code folder on a network path is not opened", async () => {
  const answer = (configDir) => ({ data: [{ id: "claude-agent", settings: { configDir } }] });
  for (const bad of ["\\\\server\\share", "//server/share", "\\\\?\\UNC\\server\\x", "C:\\a\n\\\\server\\share", "relative"]) {
    assert.equal(claude.folderOf(answer(bad)), undefined, bad);
  }
  for (const good of ["~", "~/.a", "~\\.a", "D:\\claude", "C:/claude", ""]) {
    assert.equal(claude.folderOf(answer(good)), good);
  }
});

test("Codex runs from the path that was found, never one in the current folder", windows, (t) => {
  const dir = folder(t);
  const bin = path.join(dir, "with space");
  const here = path.join(dir, "here");
  fs.mkdirSync(bin);
  fs.mkdirSync(here);
  const fake = (who) => '@echo off\r\necho {"id":2,"who":"' + who + '"}\r\necho {"id":3}\r\n';
  fs.writeFileSync(path.join(bin, "codex.cmd"), fake("found"));
  fs.writeFileSync(path.join(here, "codex.cmd"), fake("planted"));
  const system = process.env.SystemRoot + "\\System32";
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toLowerCase() !== "path"));
  const out = execFileSync(system + "\\WindowsPowerShell\\v1.0\\powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", gpt.SCRIPT], {
    env: { ...env, PATH: bin + ";" + system, USERPROFILE: dir },
    cwd: here,
    input: gpt.requests(),
    encoding: "utf8",
  });
  assert.match(out, /"who":"found"/);
});
