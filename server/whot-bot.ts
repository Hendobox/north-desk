import { DECK, legalActions, turnSeat, type Shape, type WhotAction, type WhotState } from "../src/games/whot/engine.ts";
import type { Skill } from "./bot.ts";

type Play = Extract<WhotAction, { type: "play" }>;

/**
 * Picks a legal Whot action. Equals are broken by `random`.
 * 1 may go to market. 2 prefers a plain card. 3 takes the winning card.
 * 4 uses a penalty when the next hand is short. 5 also keeps the Whot
 * until a plain card is gone, and calls the shape it holds the most of.
 */
export function chooseAction(state: WhotState, skill: Skill, random: () => number): WhotAction {
  const actions = legalActions(state);
  const market = actions.find((action) => action.type === "market");
  const plays = actions.filter((action): action is Play => action.type === "play");
  if (!market) throw new Error("The bot has no market to go to.");
  if (plays.length === 0 || skill === 1) return pick(actions, random);

  let pool = plays;
  if (skill >= 3) pool = prefer(pool, (action) => empties(state, action));
  if (skill >= 4 && nextCount(state) <= 2) pool = prefer(pool, isPenalty);
  if (skill >= 2) pool = prefer(pool, isPlain);
  if (skill >= 5) pool = prefer(pool, (action) => !isWhot(action));
  if (skill >= 5 && pool.every(isWhot)) pool = called(state, pool, random);
  if (skill >= 5) pool = highest(pool);
  return pick(pool, random);
}

function empties(state: WhotState, action: WhotAction): boolean {
  return action.type === "play" && state.hands[turnSeat(state)].length === 1;
}

function isPenalty(action: WhotAction): boolean {
  if (action.type !== "play") return false;
  const card = DECK[action.card];
  return card?.number === 1 || card?.number === 2 || card?.number === 5 || card?.number === 8 || card?.number === 14;
}

function isPlain(action: WhotAction): boolean {
  return action.type === "play" && !isPenalty(action) && !isWhot(action);
}

function isWhot(action: WhotAction): boolean {
  return action.type === "play" && DECK[action.card]?.shape === "whot";
}

function called(state: WhotState, pool: readonly Play[], random: () => number): Play[] {
  const counts = new Map<Shape, number>();
  for (const id of state.hands[turnSeat(state)]) {
    const card = DECK[id];
    if (!card || card.shape === "whot") continue;
    counts.set(card.shape, (counts.get(card.shape) ?? 0) + 1);
  }
  let best = 0;
  for (const value of counts.values()) best = Math.max(best, value);
  const shapes = [...counts.entries()].filter((entry) => entry[1] === best).map((entry) => entry[0]);
  const shape = shapes[Math.min(shapes.length - 1, Math.max(0, Math.floor(random() * shapes.length)))];
  if (!shape) return [...pool];
  const matched = pool.filter((action) => action.call === shape);
  return matched.length > 0 ? matched : [...pool];
}

function highest(pool: readonly Play[]): Play[] {
  const numbers = pool.map((action) => (action.type === "play" ? (DECK[action.card]?.number ?? 0) : 0));
  const best = Math.max(...numbers);
  return pool.filter((action) => DECK[action.card]?.number === best);
}

function nextCount(state: WhotState): number {
  const seat = state.seats[(state.turn + 1) % state.seats.length];
  return seat ? state.hands[seat].length : 0;
}

function prefer<T extends WhotAction>(pool: readonly T[], keep: (action: T) => boolean): T[] {
  const chosen = pool.filter(keep);
  return chosen.length > 0 ? chosen : [...pool];
}

function pick(pool: readonly WhotAction[], random: () => number): WhotAction {
  const index = Math.min(pool.length - 1, Math.max(0, Math.floor(random() * pool.length)));
  const chosen = pool[index] ?? pool[0];
  if (!chosen) throw new Error("The bot has no legal card.");
  return chosen;
}
