import { COIN_PACKAGES } from "@/lib/coins";
import { supabase } from "@/services/supabase";
import type { GameId } from "@/lib/games";
import {
  fetchGameStats,
  fetchLeaderboard,
  fetchDisconnectNotice,
  fetchLimits,
  fetchProfile,
  fetchTransactions,
  fetchWallet,
} from "@/services/account";

export async function fetchAccountProfile(userId: string) {
  return fetchProfile(userId);
}

export async function fetchAccountGameStats(userId: string) {
  return fetchGameStats(userId);
}

export async function fetchAccountWallet(userId: string) {
  return fetchWallet(userId);
}

export async function fetchAccountTransactions(userId: string) {
  return fetchTransactions(userId);
}

export async function fetchAccountDisconnectNotice(userId: string) {
  return fetchDisconnectNotice(userId);
}

export async function fetchAccountLimits(userId: string) {
  return fetchLimits(userId);
}

export async function fetchCoinPackages() {
  if (!supabase) return COIN_PACKAGES;
  const { data, error } = await supabase.from("coin_packages").select("id, pc, ngn").eq("active", true).order("sort_order");
  if (error || !data?.length) return COIN_PACKAGES;
  return data as { id: string; pc: number; ngn: number }[];
}

export async function fetchAccountLeaderboard(userId: string, scope: "week" | "all_time" | "friends", gameId?: GameId) {
  return fetchLeaderboard(userId, scope, gameId);
}
