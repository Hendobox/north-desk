import assert from "node:assert/strict";
import test from "node:test";

import { lossLimitChoices, tierLossCap } from "./loss-limit.ts";

test("daily loss caps scale with account tier", () => {
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((tier) => tierLossCap(tier)),
    [200, 500, 2_000, 10_000, 50_000],
  );
  assert.equal(tierLossCap(0), 200);
});

test("a responsible-gaming choice cannot sit above the tier cap", () => {
  assert.deepEqual(lossLimitChoices(200), [100, 200]);
  assert.deepEqual(lossLimitChoices(50_000), [100, 200, 500, 2_000, 10_000, 50_000]);
  assert.ok(lossLimitChoices(2_000).every((step) => step <= 2_000));
});
