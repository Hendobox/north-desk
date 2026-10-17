import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { FundsSettlement, SettlementLine } from "../src/lib/settlement.ts";
import { loadEnv } from "./env.ts";
import type { TableResult } from "./result.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const saved = new Set<string>();

export interface RecordedPlayer {
  user_id: string;
  seat: number;
  color: string;
  result: "win" | "loss" | "draw";
  completed: boolean;
}

export function weekStart(today = new Date()): string {
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const weekday = date.getDay();
  const mondayOffset = weekday === 0 ? -6 : 1 - weekday;
  date.setDate(date.getDate() + mondayOffset);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function playersFromResult(result: TableResult, substitutes: ReadonlySet<string> = new Set()): RecordedPlayer[] {
  return result.seats.flatMap((seat, index) => {
    if (!UUID.test(seat.playerId)) return [];
    const outcome = result.draw ? "draw" : seat.color === result.winner ? "win" : "loss";
    return [{ user_id: seat.playerId, seat: index, color: seat.color, result: outcome, completed: !substitutes.has(seat.playerId) }];
  });
}

function serviceClient(): SupabaseClient | null {
  loadEnv();
  const url = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key?.startsWith("sb_secret_")) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * Write a finished table once. Fun play records the match and XP.
 * Funds play also moves play coins inside the database. Guests and bots are skipped.
 * Without the server key, the table still finishes and nothing is written.
 */
export async function recordFinishedMatch(input: {
  gameId: "ludo" | "chess" | "whot" | "draft";
  roomId: string;
  mode?: "fun" | "funds";
  stakePc?: number;
  result: TableResult;
  substitutes?: ReadonlySet<string>;
}): Promise<FundsSettlement | null> {
  if (saved.has(input.roomId)) return null;
  const players = playersFromResult(input.result, input.substitutes);
  if (players.length === 0) {
    saved.add(input.roomId);
    return null;
  }
  const client = serviceClient();
  if (!client) {
    console.warn("Match result was not saved. Add SUPABASE_SECRET_KEY to .env for the game server.");
    return null;
  }
  saved.add(input.roomId);
  const { error } = await client.rpc("record_finished_match", {
    payload: {
      match_id: input.roomId,
      game_id: input.gameId,
      mode: input.mode ?? "fun",
      stake_pc: input.stakePc ?? 0,
      table_code: input.roomId,
      week_start: weekStart(),
      players,
    },
  });
  if (error) {
    saved.delete(input.roomId);
    console.warn(`Match result was not saved: ${error.message}`);
    return null;
  }
  if ((input.mode ?? "fun") !== "funds") return null;
  const { data, error: readError } = await client.from("funds_settlements").select("payload").eq("match_id", input.roomId).maybeSingle();
  if (readError || !data?.payload) {
    if (readError) console.warn(`Settlement notice was not read: ${readError.message}`);
    return null;
  }
  return settlementFromPayload(data.payload);
}

function settlementFromPayload(payload: unknown): FundsSettlement | null {
  if (!payload || typeof payload !== "object") return null;
  const body = payload as Partial<FundsSettlement> & { lines?: SettlementLine[] };
  if (!Array.isArray(body.lines)) return null;
  return {
    poolPc: numberOrZero(body.poolPc),
    livePc: numberOrZero(body.livePc),
    feePc: numberOrZero(body.feePc),
    payoutPc: numberOrZero(body.payoutPc),
    retainedPc: numberOrZero(body.retainedPc),
    savedPc: numberOrZero(body.savedPc),
    lostPc: numberOrZero(body.lostPc),
    lines: body.lines,
  };
}

function numberOrZero(value: unknown): number {
  return typeof value === "number" ? value : 0;
}
