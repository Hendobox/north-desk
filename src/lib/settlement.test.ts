import assert from "node:assert/strict";
import test from "node:test";

import { STAKE_CHOICES } from "../games/queue/protocol.ts";
import { settleFundsTable, type FundsSeat } from "./settlement.ts";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const D = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const seat = (userId: string, result: FundsSeat["result"], completed: boolean): FundsSeat => ({ userId, result, completed });

test("a disconnected winner collects half of each player who stayed and all of a dropped opponent", () => {
  const settled = settleFundsTable(100, [
    seat(A, "win", false),
    seat(B, "loss", true),
    seat(C, "loss", true),
    seat(D, "loss", false),
  ]);
  assert.equal(settled.poolPc, 400);
  assert.equal(settled.livePc, 200);
  assert.equal(settled.feePc, 10);
  assert.equal(settled.payoutPc, 290);
  assert.equal(settled.retainedPc, 0);
  assert.equal(settled.savedPc, 100);
  assert.equal(settled.lostPc, 200);
  const byId = new Map(settled.lines.map((line) => [line.userId, line]));
  assert.equal(byId.get(A)?.returnedPc, 0);
  assert.equal(byId.get(A)?.lostPc, 0);
  assert.equal(byId.get(A)?.payoutPc, 290);
  assert.equal(byId.get(B)?.returnedPc, 50);
  assert.equal(byId.get(C)?.returnedPc, 50);
  assert.equal(byId.get(D)?.returnedPc, 0);
  assert.equal(byId.get(A)?.notice, "Your bot won, but disconnected players only collect half exposure. You received 290 PC.");
  assert.equal(byId.get(B)?.notice, "You lost, but completed the match. 50% of your stake (50 PC) was returned.");
  assert.equal(byId.get(D)?.notice, "You disconnected. Your bot lost. Full stake lost.");
});

test("a disconnected loser loses the full stake and the connected winner takes the pot", () => {
  const settled = settleFundsTable(100, [seat(A, "loss", false), seat(B, "win", true)]);
  assert.equal(settled.feePc, 10);
  assert.equal(settled.payoutPc, 190);
  assert.equal(settled.retainedPc, 0);
  assert.equal(settled.savedPc, 0);
  const byId = new Map(settled.lines.map((line) => [line.userId, line]));
  assert.equal(byId.get(A)?.lostPc, 100);
  assert.equal(byId.get(A)?.notice, "You disconnected. Your bot lost. Full stake lost.");
  assert.equal(byId.get(B)?.notice, "You won 190 PC after fee.");
});

test("an odd stake saves the floored half and leaves the extra coin live", () => {
  const settled = settleFundsTable(25, [seat(A, "win", false), seat(B, "loss", true)]);
  const byId = new Map(settled.lines.map((line) => [line.userId, line]));
  assert.equal(byId.get(B)?.returnedPc, 12);
  assert.equal(settled.livePc, 13);
  assert.equal(settled.feePc, 1);
  assert.equal(settled.payoutPc, 37);
  assert.equal(settled.retainedPc, 0);
});

test("a draw returns every stake", () => {
  const settled = settleFundsTable(100, [seat(A, "draw", false), seat(B, "draw", true)]);
  assert.equal(settled.feePc, 0);
  assert.equal(settled.payoutPc, 0);
  assert.equal(settled.savedPc, 200);
  assert.ok(settled.lines.every((line) => line.returnedPc === 100));
});

test("the queue uses ten stake tiers", () => {
  assert.deepEqual([...STAKE_CHOICES], [10, 25, 50, 100, 200, 500, 1000, 2000, 5000, 10000]);
});
