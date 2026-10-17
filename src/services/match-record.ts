import { supabase } from "@/services/supabase";

export interface MatchRecord {
  id: string;
  gameId: string;
  mode: string;
  stakePc: number;
  status: string;
  feePc: number;
  winnerName: string | null;
  players: { name: string; result: string | null; seat: number }[];
}

export async function fetchMatchRecord(matchId: string): Promise<MatchRecord | null> {
  if (!supabase) return null;
  const { data: match, error } = await supabase
    .from("matches")
    .select("id, game_id, mode, stake_pc, status, winner_user_id, fee_pc")
    .eq("id", matchId)
    .maybeSingle();
  if (error || !match) return null;
  const { data: seats } = await supabase
    .from("match_players")
    .select("user_id, seat, result")
    .eq("match_id", matchId)
    .order("seat");
  const ids = [...new Set((seats ?? []).map((seat) => seat.user_id))];
  const { data: profiles } = ids.length
    ? await supabase.from("profiles").select("id, display_name").in("id", ids)
    : { data: [] as { id: string; display_name: string }[] };
  const names = new Map((profiles ?? []).map((profile) => [profile.id, profile.display_name as string]));
  return {
    id: match.id,
    gameId: match.game_id,
    mode: match.mode,
    stakePc: match.stake_pc,
    status: match.status,
    feePc: match.fee_pc ?? 0,
    winnerName: match.winner_user_id ? (names.get(match.winner_user_id) ?? "Player") : null,
    players: (seats ?? []).map((seat) => ({
      name: names.get(seat.user_id) ?? "Player",
      result: seat.result,
      seat: seat.seat,
    })),
  };
}
