import assert from "node:assert/strict";
import { test } from "node:test";

import { JOIN_GRACE_MS, QUEUE_WINDOW_MS, type QueueServerMessage } from "../src/games/queue/protocol.ts";
import { FundsQueue, type QueueClock, type WalletPort } from "./queue.ts";

function clock(): QueueClock & { advance(ms: number): Promise<void> } {
  let now = 1_000;
  const timers: { at: number; run: () => void; cancelled: boolean }[] = [];
  return {
    now: () => now,
    schedule(delayMs, run) {
      const item = { at: now + delayMs, run, cancelled: false };
      timers.push(item);
      return () => {
        item.cancelled = true;
      };
    },
    async advance(ms) {
      const target = now + ms;
      for (;;) {
        const pending = timers.filter((item) => !item.cancelled && item.at <= target).sort((a, b) => a.at - b.at);
        const next = pending[0];
        if (!next) {
          now = target;
          break;
        }
        now = next.at;
        const batch = timers.filter((item) => !item.cancelled && item.at === now);
        for (const item of batch) item.cancelled = true;
        for (const item of batch) item.run();
      }
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

function wallet(): WalletPort & { holds: string[]; opened: string[][]; refunded: string[] } {
  let serial = 0;
  const book = {
    holds: [] as string[],
    opened: [] as string[][],
    refunded: [] as string[],
  };
  return {
    ...book,
    async placeHold() {
      serial += 1;
      const id = `hold-${serial}`;
      book.holds.push(id);
      return id;
    },
    async releaseHold(holdId) {
      const index = book.holds.indexOf(holdId);
      if (index >= 0) book.holds.splice(index, 1);
    },
    async openMatch(_matchId, _gameId, _seats, _stake, holdIds) {
      book.opened.push([...holdIds]);
      for (const holdId of holdIds) {
        const index = book.holds.indexOf(holdId);
        if (index >= 0) book.holds.splice(index, 1);
      }
    },
    async refundMatch(matchId) {
      book.refunded.push(matchId);
    },
  };
}

function listen() {
  const events: { playerId: string; message: QueueServerMessage }[] = [];
  return {
    events,
    onEvent(playerId: string, message: QueueServerMessage) {
      events.push({ playerId, message });
    },
  };
}

const player = (playerId: string, stakePc = 100, gameId: "whot" | "ludo" | "chess" = "whot", playerCount: 2 | 4 = 2) => ({
  playerId,
  name: playerId,
  gameId,
  playerCount,
  stakePc,
});

test("two humans searching the same table are seated together", async () => {
  const book = wallet();
  const heard = listen();
  const queue = new FundsQueue(book, clock(), heard.onEvent);
  await Promise.all([queue.join(player("ada")), queue.join(player("zuri"))]);
  const matched = heard.events.filter((event) => event.message.type === "matched");
  assert.equal(matched.length, 2);
  assert.equal(book.opened.length, 1);
  assert.deepEqual(book.opened[0], ["hold-1", "hold-2"]);
  const first = matched[0]?.message;
  const second = matched[1]?.message;
  if (first?.type !== "matched" || second?.type !== "matched") return assert.fail("both players should match");
  assert.equal(first.roomId, second.roomId);
  assert.notEqual(first.seat, second.seat);
  assert.equal(first.players.length, 2);
  assert.equal(queue.roster(first.roomId)?.started, false);
});

test("a different stake waits instead of joining the other search", async () => {
  const book = wallet();
  const heard = listen();
  const queue = new FundsQueue(book, clock(), heard.onEvent);
  await Promise.all([queue.join(player("ada", 50)), queue.join(player("zuri", 100))]);
  assert.equal(heard.events.filter((event) => event.message.type === "matched").length, 0);
  assert.equal(heard.events.filter((event) => event.message.type === "queued").length, 2);
  assert.equal(book.opened.length, 0);
});

test("the search window returns the stake when nobody else arrives", async () => {
  const book = wallet();
  const heard = listen();
  const time = clock();
  const queue = new FundsQueue(book, time, heard.onEvent);
  await queue.join(player("ada"));
  await time.advance(QUEUE_WINDOW_MS);
  const last = heard.events.at(-1)?.message;
  assert.equal(last?.type, "refunded");
  if (last?.type === "refunded") assert.match(last.message, /back in your wallet/);
  assert.deepEqual(book.holds, []);
  assert.equal(book.opened.length, 0);
});

test("leaving the search returns the stake", async () => {
  const book = wallet();
  const heard = listen();
  const queue = new FundsQueue(book, clock(), heard.onEvent);
  await queue.join(player("ada"));
  await queue.cancel("ada");
  assert.equal(heard.events.at(-1)?.message.type, "refunded");
  assert.deepEqual(book.holds, []);
});

test("four seats wait for four humans and do not start early", async () => {
  const book = wallet();
  const heard = listen();
  const queue = new FundsQueue(book, clock(), heard.onEvent);
  await queue.join(player("a", 100, "ludo", 4));
  await queue.join(player("b", 100, "ludo", 4));
  await queue.join(player("c", 100, "ludo", 4));
  assert.equal(book.opened.length, 0);
  await queue.join(player("d", 100, "ludo", 4));
  assert.equal(book.opened.length, 1);
  assert.equal(book.opened[0]?.length, 4);
  const matched = heard.events.filter((event) => event.message.type === "matched");
  assert.equal(matched.length, 4);
});

test("a third pair is not left behind when two tables can form", async () => {
  const book = wallet();
  const heard = listen();
  const queue = new FundsQueue(book, clock(), heard.onEvent);
  await Promise.all([
    queue.join(player("a")),
    queue.join(player("b")),
    queue.join(player("c")),
    queue.join(player("d")),
  ]);
  assert.equal(book.opened.length, 2);
  assert.equal(heard.events.filter((event) => event.message.type === "matched").length, 4);
});

test("chess does not open a four-seat money table", async () => {
  const book = wallet();
  const heard = listen();
  const queue = new FundsQueue(book, clock(), heard.onEvent);
  await queue.join(player("ada", 100, "chess", 4));
  assert.equal(heard.events[0]?.message.type, "rejected");
  assert.deepEqual(book.holds, []);
});

test("a matched table refunds if the players never sit down", async () => {
  const book = wallet();
  const heard = listen();
  const time = clock();
  const dropped: string[] = [];
  const queue = new FundsQueue(book, time, heard.onEvent, {
    onAbandon(roomId) {
      dropped.push(roomId);
    },
  });
  await Promise.all([queue.join(player("ada")), queue.join(player("zuri"))]);
  const roomId = heard.events.find((event) => event.message.type === "matched")?.message;
  if (roomId?.type !== "matched") return assert.fail("expected a match");
  await time.advance(JOIN_GRACE_MS);
  assert.deepEqual(dropped, [roomId.roomId]);
  assert.deepEqual(book.refunded, [roomId.roomId]);
  assert.equal(queue.roster(roomId.roomId), null);
});

test("a started table is not refunded when the join window ends", async () => {
  const book = wallet();
  const heard = listen();
  const time = clock();
  const queue = new FundsQueue(book, time, heard.onEvent);
  await Promise.all([queue.join(player("ada")), queue.join(player("zuri"))]);
  const roomId = heard.events.find((event) => event.message.type === "matched")?.message;
  if (roomId?.type !== "matched") return assert.fail("expected a match");
  queue.markStarted(roomId.roomId);
  await time.advance(JOIN_GRACE_MS);
  assert.deepEqual(book.refunded, []);
  assert.equal(queue.roster(roomId.roomId)?.started, true);
});
