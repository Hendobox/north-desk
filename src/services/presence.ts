import { GAME_ORDER, type GameId } from "@/lib/games";
import { supabase } from "@/services/supabase";

export interface LivePresence {
  playing: number;
  byGame: Record<GameId, number>;
  names: string[];
  readable: boolean;
}

const EMPTY_GAMES: Record<GameId, number> = { ludo: 0, chess: 0, whot: 0, draft: 0 };

export function emptyPresence(readable = true): LivePresence {
  return { playing: 0, byGame: { ...EMPTY_GAMES }, names: [], readable };
}

/** People seated in matches the database still marks live. */
export async function fetchLivePresence(): Promise<LivePresence> {
  if (!supabase) return emptyPresence(false);
  const { data: matches, error } = await supabase.from("matches").select("id, game_id").eq("status", "live");
  if (error) return emptyPresence(false);
  if (!matches?.length) return emptyPresence();
  const ids = matches.map((match) => match.id);
  const { data: seats, error: seatError } = await supabase.from("match_players").select("match_id, user_id").in("match_id", ids);
  if (seatError) return emptyPresence(false);
  if (!seats?.length) return emptyPresence();
  const userIds = [...new Set(seats.map((seat) => seat.user_id))];
  const { data: profiles } = await supabase.from("profiles").select("id, display_name").in("id", userIds);
  const names = new Map((profiles ?? []).map((profile) => [profile.id, profile.display_name as string]));
  const gameOf = new Map(matches.map((match) => [match.id, match.game_id as string]));
  const seen = new Set<string>();
  const perGame = new Map<GameId, Set<string>>(GAME_ORDER.map((game) => [game, new Set()]));
  for (const seat of seats) {
    seen.add(seat.user_id);
    const game = gameOf.get(seat.match_id);
    if (game && perGame.has(game as GameId)) perGame.get(game as GameId)?.add(seat.user_id);
  }
  const byGame = { ...EMPTY_GAMES };
  for (const game of GAME_ORDER) byGame[game] = perGame.get(game)?.size ?? 0;
  return {
    playing: seen.size,
    byGame,
    names: userIds.map((id) => names.get(id) || "Player").sort((a, b) => a.localeCompare(b)),
    readable: true,
  };
}

export function presenceLine(names: readonly string[], readable = true): string {
  if (!readable) return "Live table counts are unavailable";
  if (names.length === 0) return "No one is in a live table";
  if (names.length === 1) return `${names[0]} is in a live table`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are in a live table`;
  return `${names[0]}, ${names[1]} + ${names.length - 2} more are in a live table`;
}
