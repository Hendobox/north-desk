import { useQuery } from "@tanstack/react-query";

import type { GameId } from "@/lib/games";
import { useAuth } from "@/providers/auth-provider";
import { fetchAgeStatus } from "@/services/account";
import { fetchLivePresence } from "@/services/presence";
import {
  fetchAccountDisconnectNotice,
  fetchAccountGameStats,
  fetchAccountLeaderboard,
  fetchAccountLimits,
  fetchAccountProfile,
  fetchAccountTransactions,
  fetchAccountWallet,
  fetchCoinPackages,
} from "@/services/catalog";

export function useProfile() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: ["profile", userId],
    queryFn: () => fetchAccountProfile(userId as string),
    enabled: Boolean(userId),
  });
}

export function useGameStats() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: ["game-stats", userId],
    queryFn: () => fetchAccountGameStats(userId as string),
    enabled: Boolean(userId),
  });
}

export function useWallet() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: ["wallet", userId],
    queryFn: () => fetchAccountWallet(userId as string),
    enabled: Boolean(userId),
  });
}

export function useTransactions() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: ["transactions", userId],
    queryFn: () => fetchAccountTransactions(userId as string),
    enabled: Boolean(userId),
  });
}

export function useDisconnectNotice() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: ["disconnect-notice", userId],
    queryFn: () => fetchAccountDisconnectNotice(userId as string),
    enabled: Boolean(userId),
  });
}

export function useLimits() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: ["limits", userId],
    queryFn: () => fetchAccountLimits(userId as string),
    enabled: Boolean(userId),
  });
}

export function useAgeStatus() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: ["age", userId],
    queryFn: () => fetchAgeStatus(userId as string),
    enabled: Boolean(userId),
  });
}

export function useLivePresence() {
  return useQuery({ queryKey: ["live-presence"], queryFn: fetchLivePresence, refetchInterval: 15_000 });
}

export function useCoinPackages() {
  return useQuery({ queryKey: ["coin-packages"], queryFn: fetchCoinPackages });
}

export function useLeaderboard(scope: "week" | "all_time" | "friends", gameId?: GameId) {
  const { userId } = useAuth();
  return useQuery({
    queryKey: ["leaderboard", userId, scope, gameId ?? "all"],
    queryFn: () => fetchAccountLeaderboard(userId as string, scope, gameId),
    enabled: Boolean(userId),
  });
}
