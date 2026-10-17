import { GAME_ORDER, type GameId } from "@/lib/games";
import { tierLossCap } from "@/lib/loss-limit";
import { currentWeekStart, exclusionUntil, joinedLabel, toIsoDate, watDayStart, weekEndsLabel, weekRangeLabel } from "@/lib/dates";
import { isLicensedCountry, parseDateOfBirth } from "@/lib/regions";
import { supabase } from "@/services/supabase";
import type { AgeVerificationValues, LimitsValues } from "@/schemas/forms";
import type { GameStat, LeaderboardSnapshot, Profile, ResponsibleLimits, WalletSnapshot, WalletTransaction } from "@/types/domain";

interface ProfileRow {
  id: string;
  display_name: string;
  handle: string;
  city: string | null;
  country_code: string | null;
  level: number;
  level_label: string;
  created_at: string;
}

interface AgeRow {
  date_of_birth: string;
  country_code: string;
  location_label: string | null;
  declared_legal_age: boolean;
  location_check_allowed: boolean;
  verified_at: string | null;
}

interface LimitsRow {
  daily_deposit_limit_pc: number;
  monthly_deposit_limit_pc: number;
  daily_loss_limit_pc: number;
  session_reminder_enabled: boolean;
  exclusion_label: string | null;
  self_excluded_until: string | null;
}

interface WalletRow {
  balance_pc: number;
  in_play_pc: number;
}

interface TransactionRow {
  id: string;
  kind: string;
  amount_pc: number;
  amount_ngn: number | null;
  status: string;
  note: string | null;
  created_at: string;
}

export interface AgeStatus {
  confirmed: boolean;
  verified: boolean;
  excludedUntil: string | null;
}

const CREDIT_KINDS = new Set(["purchase", "staging_purchase", "payout", "refund", "referral_credit", "incentive_prize"]);

const TRANSACTION_TITLES: Record<string, string> = {
  purchase: "Coin purchase",
  staging_purchase: "Test coin purchase",
  withdrawal: "Bank withdrawal",
  staging_withdrawal: "Test withdrawal",
  hold: "Stake held",
  stake: "Match stake",
  payout: "Match payout",
  refund: "Stake returned",
  notice: "Match result",
  tip: "Tip",
  spectator_bet: "Spectator wager",
  referral_credit: "Referral bonus",
  incentive_prize: "Weekly incentive prize",
};

function requireClient() {
  if (!supabase) {
    throw new Error("Supabase is not configured.");
  }
  return supabase;
}

function displayNameOf(value: { display_name: string } | { display_name: string }[] | null): string {
  if (!value) {
    return "Player";
  }
  return Array.isArray(value) ? value[0]?.display_name ?? "Player" : value.display_name;
}

export async function fetchAgeStatus(userId: string): Promise<AgeStatus> {
  const client = requireClient();
  const [{ data: age, error: ageError }, { data: limits, error: limitsError }] = await Promise.all([
    client
      .from("age_verifications")
      .select("declared_legal_age, location_check_allowed, country_code, verified_at")
      .eq("user_id", userId)
      .maybeSingle(),
    client.from("responsible_gaming_settings").select("self_excluded_until").eq("user_id", userId).maybeSingle(),
  ]);
  if (ageError) {
    throw new Error(ageError.message);
  }
  if (limitsError) {
    throw new Error(limitsError.message);
  }
  const confirmed = Boolean(
    age?.declared_legal_age && age.location_check_allowed && isLicensedCountry(age.country_code),
  );
  return {
    confirmed,
    verified: Boolean(age?.verified_at),
    excludedUntil: limits?.self_excluded_until ?? null,
  };
}

export async function fetchProfile(userId: string): Promise<Profile> {
  const client = requireClient();
  const [{ data: profile, error }, age, board] = await Promise.all([
    client.from("profiles").select("id, display_name, handle, city, country_code, level, level_label, created_at").eq("id", userId).single(),
    fetchAgeStatus(userId),
    client
      .from("leaderboard_entries")
      .select("xp, rank")
      .eq("user_id", userId)
      .eq("scope", "global")
      .eq("period", "week")
      .eq("week_start", currentWeekStart())
      .maybeSingle(),
  ]);
  if (board.error) {
    throw new Error(board.error.message);
  }
  if (error || !profile) {
    throw new Error(error?.message ?? "Profile was not found.");
  }
  const row = profile as ProfileRow;
  const stats = await fetchGameStats(userId);
  const played = stats.reduce((sum, stat) => sum + stat.played, 0);
  const wins = stats.reduce((sum, stat) => sum + stat.wins, 0);
  const place = row.city || row.country_code || "Location not set";
  return {
    id: row.id,
    displayName: row.display_name,
    handle: `@${row.handle}`,
    city: place,
    countryCode: row.country_code ?? "",
    joinedLabel: joinedLabel(row.created_at),
    level: row.level,
    levelLabel: row.level_label,
    verified: age.verified,
    ageConfirmed: age.confirmed,
    gamesPlayed: played,
    wins,
    winRateLabel: played === 0 ? "0%" : `${Math.round((wins / played) * 100)}%`,
    weeklyRank: board.data?.rank ?? null,
    weeklyXp: board.data?.xp ?? 0,
    rankDeltaLabel: board.data ? "This week" : "No ranked games yet",
  };
}

export async function fetchGameStats(userId: string): Promise<GameStat[]> {
  const client = requireClient();
  const { data, error } = await client.from("match_players").select("result, matches(game_id)").eq("user_id", userId);
  if (error) {
    throw new Error(error.message);
  }
  const played = new Map<GameId, number>();
  const wins = new Map<GameId, number>();
  for (const row of data ?? []) {
    const record = row as {
      result: string | null;
      matches: { game_id: string } | { game_id: string }[] | null;
    };
    const match = record.matches;
    const gameId = Array.isArray(match) ? match[0]?.game_id : match?.game_id;
    if (gameId === "ludo" || gameId === "chess" || gameId === "whot" || gameId === "draft") {
      played.set(gameId, (played.get(gameId) ?? 0) + 1);
      if (record.result === "win") wins.set(gameId, (wins.get(gameId) ?? 0) + 1);
    }
  }
  return GAME_ORDER.map((gameId) => ({
    gameId,
    played: played.get(gameId) ?? 0,
    wins: wins.get(gameId) ?? 0,
  }));
}

export async function fetchDisconnectNotice(userId: string): Promise<{ warning: string | null; lockedUntil: string | null }> {
  const client = requireClient();
  const { data, error } = await client.from("profiles").select("disconnect_warning, stake_locked_until").eq("id", userId).maybeSingle();
  if (error) throw new Error(error.message);
  const row = data as { disconnect_warning: string | null; stake_locked_until: string | null } | null;
  return { warning: row?.disconnect_warning ?? null, lockedUntil: row?.stake_locked_until ?? null };
}

export async function fetchLimits(userId: string): Promise<ResponsibleLimits> {
  const client = requireClient();
  const { data, error } = await client
    .from("responsible_gaming_settings")
    .select("daily_deposit_limit_pc, monthly_deposit_limit_pc, daily_loss_limit_pc, session_reminder_enabled, exclusion_label, self_excluded_until")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  const row = data as LimitsRow | null;
  const exclusion = row?.exclusion_label === "24h" || row?.exclusion_label === "7d" || row?.exclusion_label === "6m" ? row.exclusion_label : "7d";
  const profile = await client.from("profiles").select("bot_tier").eq("id", userId).maybeSingle();
  const tier = profile.data && typeof profile.data.bot_tier === "number" ? profile.data.bot_tier : 1;
  const botTier = tier === 2 || tier === 3 || tier === 4 || tier === 5 ? tier : 1;
  return {
    dailyDepositPc: row?.daily_deposit_limit_pc ?? 1000,
    monthlyDepositPc: row?.monthly_deposit_limit_pc ?? 5000,
    dailyLossPc: row?.daily_loss_limit_pc ?? tierLossCap(botTier),
    botTier,
    lossCapPc: tierLossCap(botTier),
    sessionReminder: row?.session_reminder_enabled ?? true,
    exclusion,
    excludedUntil: row?.self_excluded_until ?? null,
  };
}

export async function fetchWallet(userId: string): Promise<WalletSnapshot> {
  const client = requireClient();
  const [walletResult, limits, transactions] = await Promise.all([
    client.from("wallets").select("balance_pc, in_play_pc").eq("user_id", userId).maybeSingle(),
    fetchLimits(userId),
    fetchTransactions(userId),
  ]);
  if (walletResult.error) {
    throw new Error(walletResult.error.message);
  }
  const wallet = walletResult.data as WalletRow | null;
  const start = watDayStart();
  const depositedTodayPc = transactions
    .filter((item) => (item.kind === "purchase" || item.kind === "staging_purchase") && item.status === "complete" && item.note !== "Staging account reset." && new Date(item.createdAt) >= start)
    .reduce((sum, item) => sum + item.amountPc, 0);
  return {
    balancePc: wallet?.balance_pc ?? 0,
    inPlayPc: wallet?.in_play_pc ?? 0,
    depositedTodayPc,
    dailyDepositLimitPc: limits.dailyDepositPc,
    cardLabel: "No card on file",
  };
}

export async function fetchTransactions(userId: string): Promise<WalletTransaction[]> {
  const client = requireClient();
  const { data, error } = await client
    .from("wallet_transactions")
    .select("id, kind, amount_pc, amount_ngn, status, note, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) {
    throw new Error(error.message);
  }
  return ((data ?? []) as TransactionRow[]).map((row) => {
    const when = new Date(row.created_at).toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
    const money = row.amount_ngn ? ` · ₦${row.amount_ngn.toLocaleString("en-NG")}` : "";
    return {
      id: row.id,
      kind: row.kind,
      title:
        row.kind === "notice" && row.note
          ? row.note
          : (row.kind === "referral_credit" || row.kind === "incentive_prize") && row.note
            ? row.note
            : TRANSACTION_TITLES[row.kind] ?? "Wallet activity",
      detail: `${when}${money} · ${row.status}`,
      amountPc: Math.abs(row.amount_pc),
      direction: CREDIT_KINDS.has(row.kind) ? "credit" : "debit",
      status: row.status,
      createdAt: row.created_at,
      note: row.note,
    };
  });
}

export async function fetchLeaderboard(
  userId: string,
  scope: "week" | "all_time" | "friends",
  gameId?: GameId,
): Promise<LeaderboardSnapshot> {
  const weekStart = currentWeekStart();
  if (scope === "friends") {
    const profile = await fetchProfile(userId);
    return {
      seasonLabel: "Friends · This week",
      endsLabel: weekEndsLabel(weekStart),
      podium: [],
      rows: [],
      you: {
        rank: profile.weeklyRank,
        name: `${profile.displayName} · You`,
        xp: profile.weeklyXp,
        you: true,
        initial: profile.displayName.charAt(0).toUpperCase(),
        deltaLabel: profile.rankDeltaLabel,
      },
      emptyLabel: "Friend rankings are not connected yet.",
    };
  }
  const client = requireClient();
  let query = client
    .from("leaderboard_entries")
    .select("user_id, xp, rank, profiles(display_name)")
    .eq("scope", gameId ? "game" : "global")
    .eq("period", scope)
    .order("xp", { ascending: false })
    .limit(20);
  if (gameId) {
    query = query.eq("game_id", gameId);
  }
  query = query.eq("week_start", scope === "week" ? weekStart : "1970-01-01");
  const { data, error } = await query;
  if (error) {
    throw new Error(error.message);
  }
  const players = (data ?? []).map((row, index) => {
    const record = row as {
      user_id: string;
      xp: number;
      rank: number | null;
      profiles: { display_name: string } | { display_name: string }[] | null;
    };
    return {
      rank: record.rank ?? index + 1,
      name: displayNameOf(record.profiles),
      xp: record.xp,
      you: record.user_id === userId,
      initial: displayNameOf(record.profiles).charAt(0).toUpperCase(),
    };
  });
  const yours = players.find((player) => player.you);
  const you = yours
    ? { ...yours, name: `${yours.name} · You`, deltaLabel: scope === "week" ? "This week" : "All-time standing" }
    : await youRow(userId, 0);
  const others = players.filter((player) => !player.you);
  const ranked = new Map(others.map((player) => [player.rank, player]));
  const podium = [ranked.get(2), ranked.get(1), ranked.get(3)].filter((player) => player !== undefined);
  return {
    seasonLabel: scope === "week" ? weekRangeLabel(weekStart).replace("All games", gameId ? gameId.charAt(0).toUpperCase() + gameId.slice(1) : "All games") : `All time · ${gameId ? gameId.charAt(0).toUpperCase() + gameId.slice(1) : "All games"}`,
    endsLabel: scope === "week" ? weekEndsLabel(weekStart) : "Season never resets",
    podium,
    rows: others.filter((player) => player.rank === null || player.rank > 3),
    you,
    emptyLabel: players.length === 0 ? "No ranked games yet." : undefined,
  };
}

async function youRow(userId: string, xp: number) {
  const profile = await fetchProfile(userId);
  return {
    rank: profile.weeklyRank,
    name: `${profile.displayName} · You`,
    xp,
    you: true,
    initial: profile.displayName.charAt(0).toUpperCase(),
    deltaLabel: profile.rankDeltaLabel,
  };
}

export async function saveAgeVerification(userId: string, values: AgeVerificationValues) {
  const client = requireClient();
  const born = parseDateOfBirth(values.dateOfBirth);
  if (!born) {
    throw new Error("Enter a date like 14 June 1998.");
  }
  const { error: ageError } = await client.from("age_verifications").upsert(
    {
      user_id: userId,
      date_of_birth: toIsoDate(born),
      country_code: values.countryCode,
      location_label: values.locationLabel.trim(),
      declared_legal_age: values.declared,
      location_check_allowed: values.locationAllowed,
    },
    { onConflict: "user_id" },
  );
  if (ageError) {
    throw new Error(ageError.message);
  }
  const { error: profileError } = await client
    .from("profiles")
    .update({
      city: values.locationLabel.trim(),
      country_code: values.countryCode,
    })
    .eq("id", userId);
  if (profileError) {
    throw new Error(profileError.message);
  }
}

export async function saveLimits(userId: string, values: LimitsValues) {
  const client = requireClient();
  const { error } = await client
    .from("responsible_gaming_settings")
    .update({
      daily_deposit_limit_pc: values.dailyDepositPc,
      monthly_deposit_limit_pc: values.monthlyDepositPc,
      daily_loss_limit_pc: values.dailyLossPc,
      session_reminder_enabled: values.sessionReminder,
      exclusion_label: values.exclusion,
      self_excluded_until: exclusionUntil(values.exclusion),
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId);
  if (error) {
    throw new Error(error.message);
  }
}
