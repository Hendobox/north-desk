import assert from "node:assert/strict";
import test from "node:test";

import { handleFromName } from "./handle.ts";

test("a display name becomes a short handle with the given suffix", () => {
  assert.equal(handleFromName("Ada Okonkwo", "ab12"), "ada.okonkwo.ab12");
});

test("punctuation and extra length are dropped", () => {
  assert.equal(handleFromName("  Player---One!!!  ", "abcd"), "player.one.abcd");
  assert.equal(handleFromName("Supercalifragilistic Player", "wxyz").startsWith("supercalifragilist"), true);
  assert.equal(handleFromName("Supercalifragilistic Player", "wxyz").endsWith(".wxyz"), true);
});

test("an empty name still gets a handle", () => {
  assert.equal(handleFromName("   ", "ab12"), "player.ab12");
});
