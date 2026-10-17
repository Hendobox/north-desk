import { supabase } from "@/services/supabase";

export interface LiveSeat {
  userId: string;
  name: string;
  seat: number;
  color: string | null;
}

export interface LiveTable {
  id: string;
  gameId: string;
  mode: "fun" | "funds";
  stakePc: number;
  seats: LiveSeat[];
}

function spoken(message: string): string {
  const text = message.replace(/^.*ERROR:\s*/i, "").trim();
  return text || "That wager could not be placed.";
}

export async function fetchLiveTables(): Promise<LiveTable[]> {
  if (!supabase) return [];
  const { data: matches, error } = await supabase
    .from("matches")
    .select("id, game_id, mode, stake_pc")
    .eq("status", "live")
    .in("mode", ["fun", "funds"])
    .order("created_at", { ascending: false });
  if (error || !matches?.length) return [];
  const ids = matches.map((match) => match.id);
  const { data: rows } = await supabase.from("match_players").select("match_id, user_id, seat, color").in("match_id", ids);
  const userIds = [...new Set((rows ?? []).map((row) => row.user_id))];
  const { data: profiles } = userIds.length
    ? await supabase.from("profiles").select("id, display_name").in("id", userIds)
    : { data: [] };
  const names = new Map((profiles ?? []).map((profile) => [profile.id, profile.display_name]));
  return matches.map((match) => ({
    id: match.id,
    gameId: match.game_id,
    mode: match.mode === "funds" ? "funds" : "fun",
    stakePc: match.stake_pc,
    seats: (rows ?? [])
      .filter((row) => row.match_id === match.id)
      .map((row) => ({
        userId: row.user_id,
        name: names.get(row.user_id) || "Player",
        seat: row.seat,
        color: row.color,
      }))
      .sort((a, b) => a.seat - b.seat),
  }));
}

export async function fetchLiveTable(matchId: string): Promise<LiveTable | null> {
  const tables = await fetchLiveTables();
  return tables.find((table) => table.id === matchId) ?? null;
}

export async function placeSpectatorBet(matchId: string, backedUserId: string, stakePc: number): Promise<void> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { error } = await supabase.rpc("place_spectator_bet", {
    p_match_id: matchId,
    p_backed_user_id: backedUserId,
    p_stake_pc: stakePc,
  });
  if (error) throw new Error(spoken(error.message));
}
