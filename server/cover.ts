export type CoverReason = "disconnect" | "timeout";

type CoverHook = (roomId: string, playerId: string, reason: CoverReason) => void;
type BackHook = (roomId: string, playerId: string) => void;
type MoveHook = (roomId: string, playerId: string) => void;

let onCover: CoverHook | null = null;
let onBack: BackHook | null = null;
let onMove: MoveHook | null = null;

export function setCoverHooks(hooks: { cover: CoverHook; back: BackHook; move: MoveHook } | null) {
  onCover = hooks?.cover ?? null;
  onBack = hooks?.back ?? null;
  onMove = hooks?.move ?? null;
}

/** Mark a seat as bot-covered. Logs only the first cover of a live human seat. */
export function takeOver(auto: Set<string>, roomId: string, playerId: string, reason: CoverReason, live: boolean) {
  const already = auto.has(playerId);
  auto.add(playerId);
  if (!live || already || playerId.startsWith("bot:")) return;
  onCover?.(roomId, playerId, reason);
}

/** The covering bot completed a move while this human was still away. */
export function noteCoverMove(auto: Set<string>, roomId: string, playerId: string) {
  if (!auto.has(playerId) || playerId.startsWith("bot:")) return;
  onMove?.(roomId, playerId);
}

/** The human is playing this seat again. */
export function releaseCover(auto: Set<string>, roomId: string, playerId: string): boolean {
  const was = auto.delete(playerId);
  if (was && !playerId.startsWith("bot:")) onBack?.(roomId, playerId);
  return was;
}
