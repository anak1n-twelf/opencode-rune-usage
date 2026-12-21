"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const layout = require("../popoverlayout");

test("a normal window keeps the full layout at the fixed width", () => {
  assert.deepEqual(layout.choose({ width: 1440, height: 900 }, false), { width: 340, dense: false });
  assert.deepEqual(layout.choose({ width: 960, height: 640 }, false), { width: 340, dense: false });
});

test("a narrow or a short window is dense at the same width", () => {
  assert.deepEqual(layout.choose({ width: 825, height: 511 }, false), { width: 340, dense: true });
  assert.deepEqual(layout.choose({ width: 959, height: 900 }, false), { width: 340, dense: true });
  assert.deepEqual(layout.choose({ width: 1440, height: 639 }, false), { width: 340, dense: true });
});

test("the card is never wider than the window less the host's margin", () => {
  assert.equal(layout.choose({ width: 356, height: 800 }, true).width, 340);
  assert.equal(layout.choose({ width: 320, height: 800 }, true).width, 304);
});

test("without a window size, Layout.Narrow() decides", () => {
  assert.deepEqual(layout.choose({}, false), { width: 340, dense: false });
  assert.deepEqual(layout.choose({}, true), { width: 340, dense: true });
  assert.deepEqual(layout.choose({ width: 0, height: NaN }, false), { width: 340, dense: false });
});
