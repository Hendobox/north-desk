import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CENTER, HOME, TRACK, YARD } from "./board-map.ts";
import { SEATS } from "./engine.ts";

describe("ludo board map", () => {
  it("has 52 track squares, five home squares, and yards that stay off the path", () => {
    assert.equal(TRACK.length, 52);
    const trackKeys = new Set(TRACK.map(([row, col]) => `${row},${col}`));
    assert.equal(trackKeys.size, 52);
    for (const seat of SEATS) {
      assert.equal(HOME[seat].length, 5);
      for (const [row, col] of [...HOME[seat], ...YARD[seat]]) {
        assert.equal(trackKeys.has(`${row},${col}`), false);
      }
    }
    assert.equal(trackKeys.has(`${CENTER[0]},${CENTER[1]}`), false);
    assert.deepEqual(TRACK[0], [6, 1]);
    assert.deepEqual(TRACK[13], [1, 8]);
    assert.deepEqual(TRACK[26], [8, 13]);
    assert.deepEqual(TRACK[39], [13, 6]);
  });
});
