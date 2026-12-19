"use strict";

const test = require("node:test");
const assert = require("node:assert");
const { createCompactLatch } = require("../compactlatch");
const model = require("../model");

// A fake clock and timer queue: advance(ms) fires due timers in order, moving the clock to each one.
function makeEnv(options) {
  const opts = options || {};
  let time = 0;
  let nextId = 1;
  const timers = new Map();
  let changes = 0;

  function schedule(fn, ms) {
    const id = nextId;
    nextId += 1;
    timers.set(id, { fn: fn, at: time + Math.max(0, ms || 0) });
    return id;
  }

  function cancel(id) {
    timers.delete(id);
  }

  const latch = createCompactLatch(
    Object.assign(
      {
        now: () => time,
        schedule: schedule,
        cancel: cancel,
        onChange: () => {
          changes += 1;
        },
      },
      opts,
    ),
  );

  function advance(ms) {
    const target = time + ms;
    for (;;) {
      let firstId = null;
      let firstAt = Infinity;
      for (const [id, timer] of timers) {
        if (timer.at <= target && timer.at < firstAt) {
          firstAt = timer.at;
          firstId = id;
        }
      }
      if (firstId === null) {
        break;
      }
      const timer = timers.get(firstId);
      timers.delete(firstId);
      time = firstAt;
      timer.fn();
    }
    time = target;
  }

  return {
    latch: latch,
    advance: advance,
    pending: () => timers.size,
    changes: () => changes,
  };
}

test("returns compact immediately when the host asks for it", () => {
  const env = makeEnv();
  assert.strictEqual(env.latch.resolve("a", true), true);
  assert.strictEqual(env.pending(), 0);
  assert.strictEqual(env.changes(), 0);
});

test("returns to full after minHoldMs and calls onChange once", () => {
  const env = makeEnv({ minHoldMs: 800, oscillationMs: 1500 });
  assert.strictEqual(env.latch.resolve("a", false), false);
  env.advance(2000);
  assert.strictEqual(env.latch.resolve("a", true), true);
  assert.strictEqual(env.latch.resolve("a", false), true);
  assert.strictEqual(env.pending(), 1);
  env.advance(799);
  assert.strictEqual(env.changes(), 0);
  assert.strictEqual(env.latch.resolve("a", false), true);
  env.advance(1);
  assert.strictEqual(env.changes(), 1);
  assert.strictEqual(env.pending(), 0);
  assert.strictEqual(env.latch.resolve("a", false), false);
});

test("does not schedule duplicate timers on repeated renders", () => {
  const env = makeEnv({ minHoldMs: 800, oscillationMs: 1500 });
  env.latch.resolve("a", false);
  env.advance(2000);
  env.latch.resolve("a", true);
  for (let i = 0; i < 10; i++) {
    assert.strictEqual(env.latch.resolve("a", false), true);
    assert.strictEqual(env.pending(), 1);
  }
  env.advance(800);
  assert.strictEqual(env.changes(), 1);
  assert.strictEqual(env.pending(), 0);
});

test("oscillation doubles the hold up to maxHoldMs", () => {
  const env = makeEnv({ minHoldMs: 100, oscillationMs: 500, maxHoldMs: 1000 });
  assert.strictEqual(env.latch.resolve("a", false), false);

  // First oscillation: hold starts at 4 * minHoldMs (400).
  env.advance(10);
  assert.strictEqual(env.latch.resolve("a", true), true);
  assert.strictEqual(env.latch.resolve("a", false), true);
  env.advance(399);
  assert.strictEqual(env.latch.resolve("a", false), true);
  env.advance(1);
  assert.strictEqual(env.changes(), 1);
  assert.strictEqual(env.latch.resolve("a", false), false);

  // Second oscillation: doubles to 800.
  env.advance(10);
  assert.strictEqual(env.latch.resolve("a", true), true);
  assert.strictEqual(env.latch.resolve("a", false), true);
  env.advance(799);
  assert.strictEqual(env.latch.resolve("a", false), true);
  env.advance(1);
  assert.strictEqual(env.changes(), 2);
  assert.strictEqual(env.latch.resolve("a", false), false);

  // Third oscillation: capped at maxHoldMs (1000).
  env.advance(10);
  assert.strictEqual(env.latch.resolve("a", true), true);
  assert.strictEqual(env.latch.resolve("a", false), true);
  env.advance(999);
  assert.strictEqual(env.latch.resolve("a", false), true);
  env.advance(1);
  assert.strictEqual(env.changes(), 3);
  assert.strictEqual(env.latch.resolve("a", false), false);

  // Fourth oscillation: stays at the cap.
  env.advance(10);
  assert.strictEqual(env.latch.resolve("a", true), true);
  assert.strictEqual(env.latch.resolve("a", false), true);
  env.advance(999);
  assert.strictEqual(env.latch.resolve("a", false), true);
  env.advance(1);
  assert.strictEqual(env.changes(), 4);
  assert.strictEqual(env.latch.resolve("a", false), false);
});

test("resets the escalated hold after more than maxHoldMs without oscillating", () => {
  const env = makeEnv({ minHoldMs: 100, oscillationMs: 500, maxHoldMs: 1000 });
  assert.strictEqual(env.latch.resolve("a", false), false);

  // Escalate once to 400.
  env.advance(1);
  assert.strictEqual(env.latch.resolve("a", true), true);
  assert.strictEqual(env.latch.resolve("a", false), true);
  env.advance(400);
  assert.strictEqual(env.latch.resolve("a", false), false);

  // Escalate again to 800.
  env.advance(1);
  assert.strictEqual(env.latch.resolve("a", true), true);
  assert.strictEqual(env.latch.resolve("a", false), true);
  env.advance(800);
  assert.strictEqual(env.latch.resolve("a", false), false);

  // Stay compact without oscillating for longer than maxHoldMs: the hold decays back to minHoldMs.
  env.advance(1);
  assert.strictEqual(env.latch.resolve("a", true), true);
  env.advance(1001);
  assert.strictEqual(env.latch.resolve("a", true), true);

  // Full, then a quick compact: the new oscillation starts from 4 * minHoldMs (400), not 800/1600.
  env.advance(10);
  assert.strictEqual(env.latch.resolve("a", false), false);
  env.advance(10);
  assert.strictEqual(env.latch.resolve("a", true), true);
  assert.strictEqual(env.latch.resolve("a", false), true);
  env.advance(399);
  assert.strictEqual(env.latch.resolve("a", false), true);
  const before = env.changes();
  env.advance(1);
  assert.strictEqual(env.changes(), before + 1);
  assert.strictEqual(env.latch.resolve("a", false), false);
});

test("tracks keys independently", () => {
  const env = makeEnv({ minHoldMs: 100, oscillationMs: 500 });
  assert.strictEqual(env.latch.resolve("a", false), false);
  env.advance(10);
  assert.strictEqual(env.latch.resolve("a", true), true);
  assert.strictEqual(env.latch.resolve("a", false), true);
  assert.strictEqual(env.pending(), 1);

  // Another key with no retention is full at once.
  assert.strictEqual(env.latch.resolve("b", false), false);
  assert.strictEqual(env.pending(), 1);
  assert.strictEqual(env.latch.resolve("b", true), true);
  assert.strictEqual(env.latch.resolve("b", false), true);
  assert.strictEqual(env.pending(), 2);

  env.advance(400);
  assert.strictEqual(env.changes(), 2);
  assert.strictEqual(env.latch.resolve("a", false), false);
  assert.strictEqual(env.latch.resolve("b", false), false);
  assert.strictEqual(env.pending(), 0);
});

test("dispose cancels every pending timer", () => {
  const env = makeEnv({ minHoldMs: 100, oscillationMs: 500 });
  assert.strictEqual(env.latch.resolve("a", false), false);
  env.advance(10);
  assert.strictEqual(env.latch.resolve("a", true), true);
  assert.strictEqual(env.latch.resolve("a", false), true);
  assert.strictEqual(env.latch.resolve("b", false), false);
  env.advance(10);
  assert.strictEqual(env.latch.resolve("b", true), true);
  assert.strictEqual(env.latch.resolve("b", false), true);
  assert.strictEqual(env.pending(), 2);
  env.latch.dispose();
  assert.strictEqual(env.pending(), 0);
  env.advance(10000);
  assert.strictEqual(env.changes(), 0);
});

test("the very first compact request already holds, so the first loop does not flash", () => {
  const env = makeEnv({ minHoldMs: 100, oscillationMs: 500, maxHoldMs: 1000 });
  assert.strictEqual(env.latch.resolve("a", true), true);
  assert.strictEqual(env.latch.resolve("a", false), true);
  env.advance(99);
  assert.strictEqual(env.latch.resolve("a", false), true);
  env.advance(1);
  assert.strictEqual(env.changes(), 1);
  assert.strictEqual(env.latch.resolve("a", false), false);
});

test("a narrow-band loop settles: holds grow until the compact form stays for the cap", () => {
  const env = makeEnv({ minHoldMs: 100, oscillationMs: 500, maxHoldMs: 1000 });
  // Simulate the host: whenever the full form is drawn it asks for compact on the next frame (16 ms).
  let fullFrames = 0;
  let hostCompact = false;
  for (let frame = 0; frame < 400; frame++) {
    const compact = env.latch.resolve("a", hostCompact);
    if (!compact) fullFrames++;
    hostCompact = !compact; // full does not fit -> compact next; compact fits -> host offers full
    env.advance(16);
  }
  // 6.4 s of oscillation pressure: holds of 0.1, 0.4, 0.8 then 1 s.
  // Without the latch half the 400 frames would be full; with a 1 s cap the full form shows once per hold.
  assert.ok(fullFrames <= 9, "full frames: " + fullFrames);
});

test("chip visibility preferences default on for missing or older stores", () => {
  assert.strictEqual(model.prefShown(undefined, "showStatsChip"), true);
  assert.strictEqual(model.prefShown({}, "showStatsChip"), true);
  assert.strictEqual(model.prefShown({ chip: "remaining", sidebar: "remaining" }, "showQuotaChip"), true);
  assert.strictEqual(model.prefShown({ chip: "remaining" }, "showQuotaTitlebar"), true);
});

test("chip visibility preferences hide only on an explicit false", () => {
  assert.strictEqual(model.prefShown({ showStatsChip: false }, "showStatsChip"), false);
  assert.strictEqual(model.prefShown({ showQuotaChip: false }, "showQuotaChip"), false);
  assert.strictEqual(model.prefShown({ showQuotaTitlebar: false }, "showQuotaTitlebar"), false);
  assert.strictEqual(model.prefShown({ showStatsChip: true }, "showStatsChip"), true);
});
