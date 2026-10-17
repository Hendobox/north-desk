import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { asBotTier, type BotTier } from "./bot.ts";
import type { CoverReason } from "./cover.ts";
import { loadEnv } from "./env.ts";
import type { QueueGameId } from "../src/games/queue/protocol.ts";
import type { WalletPort } from "./queue.ts";

function serviceClient(): SupabaseClient | null {
  loadEnv();
  const url = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key?.startsWith("sb_secret_")) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function spoken(message: string): string {
  const text = message.replace(/^.*ERROR:\s*/i, "").trim();
  return text || "The stake could not be held.";
}

export function supabaseWallet(): WalletPort | null {
  const client = serviceClient();
  if (!client) return null;
  return {
    async placeHold(userId, gameId, seats, stake) {
      const { data, error } = await client.rpc("place_stake_hold", {
        p_user: userId,
        p_game: gameId,
        p_seats: seats,
        p_stake: stake,
      });
      if (error || typeof data !== "string") throw new Error(spoken(error?.message ?? "The stake could not be held."));
      return data;
    },
    async releaseHold(holdId) {
      const { error } = await client.rpc("release_stake_hold", { p_hold: holdId });
      if (error) throw new Error(spoken(error.message));
    },
    async openMatch(matchId, gameId, seats, stake, holdIds, colors) {
      const { error } = await client.rpc("open_funds_match", {
        p_match_id: matchId,
        p_game: gameId,
        p_seats: seats,
        p_stake: stake,
        p_holds: holdIds,
        p_colors: colors,
      });
      if (error) throw new Error(spoken(error.message));
    },
    async refundMatch(matchId) {
      const { error } = await client.rpc("refund_funds_match", { p_match_id: matchId });
      if (error) throw new Error(spoken(error.message));
    },
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isAccountId(value: string): boolean {
  return UUID.test(value);
}

export async function ensureLiveSeat(input: {
  matchId: string;
  gameId: QueueGameId;
  userId: string;
  seat: number;
  color: string;
}): Promise<void> {
  const client = serviceClient();
  if (!client || !UUID.test(input.userId) || input.matchId.startsWith("funds-")) return;
  const { error } = await client.rpc("ensure_live_seat", {
    p_match_id: input.matchId,
    p_game: input.gameId,
    p_user: input.userId,
    p_seat: input.seat,
    p_color: input.color,
  });
  if (error) console.warn(`Seat was not opened: ${spoken(error.message)}`);
}

export async function sendTableTransfer(input: {
  matchId: string;
  fromUserId: string;
  toUserId: string;
  amountPc: number;
  emoji: string | null;
}): Promise<{ kind: string; amountPc: number; emoji: string | null; fromName: string; toName: string } | { error: string }> {
  const client = serviceClient();
  if (!client) return { error: "The game server cannot move coins yet." };
  if (!UUID.test(input.fromUserId) || !UUID.test(input.toUserId)) return { error: "Sign in before you send coins." };
  const { data, error } = await client.rpc("send_table_transfer", {
    p_match_id: input.matchId,
    p_from: input.fromUserId,
    p_to: input.toUserId,
    p_amount: input.amountPc,
    p_emoji: input.emoji,
  });
  if (error || !data || typeof data !== "object") return { error: spoken(error?.message ?? "The gift could not be sent.") };
  const body = data as { kind?: string; amountPc?: number; emoji?: string | null; fromName?: string; toName?: string };
  return {
    kind: body.kind === "tip" ? "tip" : "gift",
    amountPc: typeof body.amountPc === "number" ? body.amountPc : input.amountPc,
    emoji: typeof body.emoji === "string" ? body.emoji : input.emoji,
    fromName: body.fromName || "Player",
    toName: body.toName || "Player",
  };
}

export async function botTierFor(userId: string): Promise<BotTier> {
  const client = serviceClient();
  if (!client || !UUID.test(userId)) return 1;
  const { data } = await client.from("profiles").select("bot_tier").eq("id", userId).maybeSingle();
  return asBotTier(data?.bot_tier);
}

export async function logDisconnect(input: {
  userId: string;
  matchId: string;
  gameId: QueueGameId;
  seatCount: number;
  stakePc: number;
  seat: string;
  reason: CoverReason;
}): Promise<void> {
  const client = serviceClient();
  if (!client || !UUID.test(input.userId)) return;
  const { error } = await client.rpc("log_seat_disconnect", {
    p_user: input.userId,
    p_match: input.matchId,
    p_game: input.gameId,
    p_seats: input.seatCount,
    p_stake: input.stakePc,
    p_seat: input.seat,
    p_reason: input.reason,
  });
  if (error) console.warn(`Disconnect was not logged: ${spoken(error.message)}`);
}

export async function recordBotCoverMove(userId: string, matchId: string): Promise<void> {
  const client = serviceClient();
  if (!client || !UUID.test(userId)) return;
  const { data, error } = await client.rpc("record_bot_cover_move", { p_user: userId, p_match: matchId });
  if (error) console.warn(`Bot cover move was not logged: ${spoken(error.message)}`);
  else if (typeof data === "string" && data) console.warn(`Disconnect policy: ${data}`);
}

export async function markSeatReturned(userId: string, matchId: string): Promise<void> {
  const client = serviceClient();
  if (!client || !UUID.test(userId)) return;
  const { error } = await client.rpc("mark_seat_returned", { p_user: userId, p_match: matchId });
  if (error) console.warn(`Return was not logged: ${spoken(error.message)}`);
}

export async function userFromToken(accessToken: string): Promise<{ id: string; name: string } | null> {
  const client = serviceClient();
  if (!client || !accessToken) return null;
  const { data, error } = await client.auth.getUser(accessToken);
  if (error || !data.user) return null;
  const meta = data.user.user_metadata?.display_name;
  const name = typeof meta === "string" && meta.trim() ? meta.trim() : "Player";
  return { id: data.user.id, name };
}
