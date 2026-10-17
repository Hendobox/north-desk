import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createClient } from "@supabase/supabase-js";
import { io, type Socket } from "socket.io-client";

import { assertShippingMode } from "../src/config/features.ts";
import type { TableServerMessage } from "../src/games/table/protocol.ts";
import { loadEnv } from "./env.ts";
import { startLudoServer } from "./index.ts";
import { manualClock } from "./room.ts";

loadEnv();

function spoken(message: string | undefined): string {
  return (message ?? "").replace(/^.*ERROR:\s*/i, "").trim();
}

describe("shipping mode", () => {
  it("crashes when fun mode and real money are both on", () => {
    assert.throws(
      () => assertShippingMode(true, true),
      /FUN_MODE_ONLY and FEATURE_REAL_MONEY cannot both be on/,
    );
    assert.doesNotThrow(() => assertShippingMode(true, false));
  });
});

describe("fun mode gates", () => {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SECRET_KEY ?? "";
  const ready = url.length > 0 && key.startsWith("sb_secret_");

  it("blocks purchases, withdrawals, stakes, spectator bets, and weekly prizes", { skip: !ready }, async () => {
    const service = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const nobody = "00000000-0000-0000-0000-000000000000";
    const calls: [string, string, Record<string, unknown>][] = [
      ["Purchases are turned off.", "purchase_coins", { p_package_id: nobody }],
      ["Withdrawals are turned off.", "withdraw_coins", { p_amount: 10 }],
      ["Staked matches are turned off.", "place_stake_hold", { p_user: nobody, p_game: "chess", p_seats: 2, p_stake: 10 }],
      ["Spectator bets are turned off.", "place_spectator_bet", { p_match_id: "fun-mode-proof", p_backed_user_id: nobody, p_stake_pc: 10 }],
      ["Weekly prizes are turned off.", "allocate_weekly_prizes", { p_week: "2099-01-05" }],
      ["Staked matches are turned off.", "open_funds_match", { p_match_id: "fun-mode-proof", p_game: "chess", p_seats: 2, p_stake: 10, p_holds: [], p_colors: [] }],
    ];
    for (const [expected, name, args] of calls) {
      const result = await service.rpc(name, args);
      assert.equal(result.error !== null, true, `${name} was allowed`);
      assert.match(spoken(result.error?.message), new RegExp(expected.replace(/[.]/g, "\\.")), `${name}: ${spoken(result.error?.message)}`);
    }
  });

  it("broadcasts a gift and leaves both wallets still", { skip: !ready }, async () => {
    const service = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: profiles, error } = await service.from("profiles").select("id, handle").in("handle", ["staging.player2", "staging.player3"]);
    if (error || !profiles || profiles.length !== 2) assert.fail(error?.message ?? "The staging players are missing.");
    const idOf = Object.fromEntries(profiles.map((row) => [row.handle, row.id as string]));
    const fromId = idOf["staging.player2"];
    const toId = idOf["staging.player3"];
    const before = await balances(service, [fromId, toId]);
    const clock = manualClock();
    const server = await startLudoServer({ port: 0, clock });
    const white = io(server.url, { transports: ["websocket"] });
    const black = io(server.url, { transports: ["websocket"] });
    const roomId = `fun-gift-${Date.now().toString(36)}`;
    try {
      await Promise.all([connected(white), connected(black)]);
      const started = Promise.all([
        onceChess(white, (message) => message.type === "sync" && message.state !== null),
        onceChess(black, (message) => message.type === "sync" && message.state !== null),
      ]);
      white.emit("chess", { type: "join", roomId, playerId: fromId, color: "white" });
      black.emit("chess", { type: "join", roomId, playerId: toId, color: "black" });
      await started;
      const seated = onceTable(
        black,
        (message) => message.type === "seated"
          && message.players.some((player) => player.userId === fromId)
          && message.players.some((player) => player.userId === toId),
      );
      white.emit("table", { type: "announce", roomId, name: "Staging Player 2" });
      black.emit("table", { type: "announce", roomId, name: "Staging Player 3" });
      await seated;
      const heard = onceTable(black, (message) => message.type === "moved" || message.type === "rejected");
      white.emit("table", { type: "gift", roomId, toUserId: toId, emoji: "👏" });
      const message = await heard;
      if (message.type !== "moved") assert.fail(message.type === "rejected" ? message.message : "The gift did not broadcast.");
      assert.equal(message.amountPc, 0);
      assert.equal(message.kind, "gift");
      assert.equal(message.emoji, "👏");
      assert.equal(message.toUserId, toId);
      const after = await balances(service, [fromId, toId]);
      assert.deepEqual(after, before);
      const { data: tips } = await service.from("tips").select("amount_pc, kind").eq("match_id", roomId);
      assert.equal(tips?.length, 1);
      assert.equal(tips?.[0]?.amount_pc, 0);
      assert.equal(tips?.[0]?.kind, "gift");
    } finally {
      white.close();
      black.close();
      clock.advance(0);
      await server.close();
      const after = await balances(service, [fromId, toId]);
      for (const [userId, wallet] of after) {
        const start = before.get(userId);
        if (!start || start.balance === wallet.balance && start.inPlay === wallet.inPlay) continue;
        await service.from("wallets").update({ balance_pc: start.balance, in_play_pc: start.inPlay }).eq("user_id", userId);
      }
      await service.from("matches").delete().eq("id", roomId);
    }
  });
});

async function balances(service: ReturnType<typeof createClient>, ids: string[]) {
  const { data, error } = await service.from("wallets").select("user_id, balance_pc, in_play_pc").in("user_id", ids);
  if (error || !data) throw new Error(error?.message ?? "Wallets could not be read.");
  return new Map(data.map((row) => [row.user_id as string, { balance: row.balance_pc as number, inPlay: row.in_play_pc as number }]));
}

function connected(socket: Socket): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("The room did not connect.")), 4000);
    timer.unref();
    socket.on("connect", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function onceChess(socket: Socket, pred: (message: { type: string; state: unknown }) => boolean): Promise<{ type: string; state: unknown }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("chess", on);
      reject(new Error("The table did not answer."));
    }, 4000);
    timer.unref();
    function on(message: { type: string; state: unknown }) {
      if (!pred(message)) return;
      clearTimeout(timer);
      socket.off("chess", on);
      resolve(message);
    }
    socket.on("chess", on);
  });
}

function onceTable(socket: Socket, pred: (message: TableServerMessage) => boolean): Promise<TableServerMessage> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("table", on);
      reject(new Error("The gift did not reach the room."));
    }, 4000);
    timer.unref();
    function on(message: TableServerMessage) {
      if (!pred(message)) return;
      clearTimeout(timer);
      socket.off("table", on);
      resolve(message);
    }
    socket.on("table", on);
  });
}
