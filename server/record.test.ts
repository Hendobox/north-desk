import assert from "node:assert/strict";
import test from "node:test";

import { playersFromResult, weekStart } from "./record.ts";

const PLAYER = "11111111-1111-4111-8111-111111111111";

test("a signed-in winner is recorded and a bot is left out", () => {
  const players = playersFromResult({
    draw: false,
    winner: "pink",
    seats: [
      { playerId: PLAYER, color: "pink" },
      { playerId: "bot:lime", color: "lime" },
    ],
  });
  assert.deepEqual(players, [{ user_id: PLAYER, seat: 0, color: "pink", result: "win", completed: true }]);
});

test("a guest table has nobody to record", () => {
  const players = playersFromResult({
    draw: false,
    winner: "white",
    seats: [
      { playerId: "guest-ab12", color: "white" },
      { playerId: "bot:black", color: "black" },
    ],
  });
  assert.deepEqual(players, []);
});

test("a draw marks every signed-in player", () => {
  const players = playersFromResult({
    draw: true,
    winner: null,
    seats: [
      { playerId: PLAYER, color: "white" },
      { playerId: "22222222-2222-4222-8222-222222222222", color: "black" },
    ],
  });
  assert.deepEqual(
    players.map((player) => player.result),
    ["draw", "draw"],
  );
});

test("the week starts on Monday", () => {
  assert.equal(weekStart(new Date(2026, 9, 15)), "2026-10-12");
  assert.equal(weekStart(new Date(2026, 9, 12)), "2026-10-12");
});
