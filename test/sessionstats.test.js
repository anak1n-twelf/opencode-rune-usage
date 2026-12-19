"use strict";
const test = require("node:test");
const assert = require("node:assert");
const SS = require("../sessionstats");

const step = (tokens, created, firstToken, streamed) => ({ id: "m", type: "assistant", created, firstToken, streamed, completed: streamed, tokens, toolMs: 0 });

test("a normal step keeps the first-token window", () => {
  // 300 tokens over 2 s after a 1 s wait: 150 tok/s.
  assert.strictEqual(SS.decodeWindow(step(300, 0, 1000, 3000)), 2000);
});

test("a short burst uses the whole step time", () => {
  assert.strictEqual(SS.decodeWindow(step(400, 0, 2000, 2015)), 2015);
});

test("an implausible speed over a long window uses the whole step time too", () => {
  // 2181 tokens in 2 s after the first token (1090 tok/s), 12 s in all: about 182 tok/s.
  const w = SS.decodeWindow(step(2181, 0, 10000, 12000));
  assert.strictEqual(w, 12000);
  assert.ok(2181 / (w / 1000) < 200);
});

test("a fast but plausible local model is not touched", () => {
  // 900 tok/s over 1 s stays as measured.
  assert.strictEqual(SS.decodeWindow(step(900, 0, 100, 1100)), 1000);
});

test("the trend spans turns so a one-step turn still has a chart", () => {
  const msgs = [
    { id: "u1", type: "user", created: 0, tokens: 0, toolMs: 0 },
    step(200, 0, 500, 2500),
    step(300, 3000, 3500, 5500),
    { id: "u2", type: "user", created: 6000, tokens: 0, toolMs: 0 },
    step(100, 7000, 7500, 8500),
  ];
  const turn = SS.turnSummary(msgs);
  assert.strictEqual(turn.stepSpeeds.length, 1);
  assert.deepStrictEqual(turn.trendSpeeds.map(Math.round), [100, 150, 100]);
});
