import assert from "node:assert/strict";
import { test } from "node:test";

import { splitWeeklyPrize } from "./prizes.ts";

test("ten percent of fees splits in half, then across four games", () => {
  const split = splitWeeklyPrize(1000);
  assert.deepEqual(split, { prizePc: 100, globalPc: 50, perGamePc: 12, keptPc: 2 });
});

test("a small fee still has a defined split", () => {
  const split = splitWeeklyPrize(10);
  assert.equal(split.prizePc, 1);
  assert.equal(split.globalPc, 0);
  assert.equal(split.perGamePc, 0);
  assert.equal(split.keptPc, 1);
});

test("no fee pays nothing", () => {
  assert.deepEqual(splitWeeklyPrize(0), { prizePc: 0, globalPc: 0, perGamePc: 0, keptPc: 0 });
});
