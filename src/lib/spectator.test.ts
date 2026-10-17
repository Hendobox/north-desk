import assert from "node:assert/strict";
import test from "node:test";

import { settleSpectatorPot } from "./spectator.ts";

const bets = [
  { id: "a", userId: "s1", backedUserId: "p1", stakePc: 100 },
  { id: "b", userId: "s2", backedUserId: "p2", stakePc: 100 },
  { id: "c", userId: "s3", backedUserId: "p1", stakePc: 50 },
];

test("winners split the spectator pot after the 5% fee", () => {
  const settled = settleSpectatorPot(bets, { refund: false, winnerId: "p1" });
  assert.equal(settled.feePc, 13);
  const paid = settled.lines.filter((line) => line.status === "won").reduce((sum, line) => sum + line.payoutPc, 0);
  assert.equal(paid + settled.feePc, 250);
  assert.deepEqual(
    settled.lines.map((line) => [line.id, line.status, line.payoutPc]),
    [
      ["a", "won", 158],
      ["b", "lost", 0],
      ["c", "won", 79],
    ],
  );
});

test("a draw or an abandoned table returns every spectator stake", () => {
  const settled = settleSpectatorPot(bets, { refund: true });
  assert.equal(settled.feePc, 0);
  assert.ok(settled.lines.every((line) => line.status === "refunded"));
  assert.equal(
    settled.lines.reduce((sum, line) => sum + line.payoutPc, 0),
    250,
  );
});

test("a pot with no winning stake is the platform fee", () => {
  const settled = settleSpectatorPot(bets, { refund: false, winnerId: "nobody" });
  assert.equal(settled.feePc, 250);
  assert.ok(settled.lines.every((line) => line.status === "lost" && line.payoutPc === 0));
});

test("a one-coin remainder goes to the larger stake", () => {
  const settled = settleSpectatorPot(
    [
      { id: "a", userId: "s1", backedUserId: "p1", stakePc: 10 },
      { id: "b", userId: "s2", backedUserId: "p1", stakePc: 10 },
      { id: "c", userId: "s3", backedUserId: "p1", stakePc: 10 },
    ],
    { refund: false, winnerId: "p1" },
  );
  assert.equal(settled.feePc, 2);
  assert.equal(
    settled.lines.reduce((sum, line) => sum + line.payoutPc, 0) + settled.feePc,
    30,
  );
  assert.deepEqual(
    settled.lines.map((line) => line.payoutPc),
    [10, 9, 9],
  );
});
