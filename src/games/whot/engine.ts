/**
 * Nigerian Whot, as pure rules. No shuffle of its own unless a random source
 * is passed in, no sockets, no money.
 *
 * The pack is the 54-card set: circle and triangle 1–5, 7, 8, 10–14; cross and
 * square 1–3, 5, 7, 10, 11, 13, 14; star 1–5, 7, 8; and five Whot cards (20).
 * Two players are dealt five cards each, and so are four. One plain card is
 * turned up. The opening card does not fire its action.
 *
 * A card may be played when it matches the shape or the number on the pile,
 * or when it is a Whot. A Whot demands a shape. The next card must be that
 * shape, or another Whot.
 *
 * 1 Hold on: the same player plays again.
 * 2 Pick two: the next player plays a 2 or draws two. Further 2s add up.
 * 5 Pick three: the same, with 5s, three cards at a time.
 * 8 Suspension: the next player is skipped. A star 8 skips two players.
 * 14 General market: every other player draws one, and the same player goes again.
 * A Whot does not answer a pick-two or a pick-three.
 *
 * Going to market is always allowed. With a penalty pending it draws that many
 * cards and the turn passes. Otherwise it draws one. An empty market is refilled
 * from the pile, leaving the top card. The first player with no cards wins.
 * There is no last-card call.
 */

export const SEATS = ["pink", "cyan", "lime", "gold"] as const;
export type Seat = (typeof SEATS)[number];

export const SHAPES = ["circle", "triangle", "cross", "square", "star"] as const;
export type Shape = (typeof SHAPES)[number];

export type CardShape = Shape | "whot";

export interface WhotCard {
  id: number;
  shape: CardShape;
  number: number;
}

export interface Penalty {
  defend: 2 | 5;
  amount: number;
}

export type Phase = "playing" | "won";

export interface WhotState {
  seats: Seat[];
  hands: Record<Seat, number[]>;
  pile: number[];
  market: number[];
  turn: number;
  call: Shape | null;
  pending: Penalty | null;
  phase: Phase;
  winner: Seat | null;
}

export interface WhotView {
  seats: readonly Seat[];
  you: Seat;
  hand: number[];
  counts: Record<Seat, number>;
  top: number | null;
  market: number;
  turn: Seat;
  call: Shape | null;
  pending: Penalty | null;
  phase: Phase;
  winner: Seat | null;
}

export type WhotAction = { type: "play"; card: number; call?: Shape } | { type: "market" };

export type WhotEvent =
  | { type: "played"; seat: Seat; card: number; call?: Shape }
  | { type: "drawn"; seat: Seat; count: number }
  | { type: "won"; winner: Seat };

export interface WhotStep {
  state: WhotState;
  events: WhotEvent[];
}

export class WhotError extends Error {
  readonly code: "action" | "phase" | "state";

  constructor(code: "action" | "phase" | "state", message: string) {
    super(message);
    this.name = "WhotError";
    this.code = code;
  }
}

const RANKS: Record<Shape, readonly number[]> = {
  circle: [1, 2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 14],
  triangle: [1, 2, 3, 4, 5, 7, 8, 10, 11, 12, 13, 14],
  cross: [1, 2, 3, 5, 7, 10, 11, 13, 14],
  square: [1, 2, 3, 5, 7, 10, 11, 13, 14],
  star: [1, 2, 3, 4, 5, 7, 8],
};

const SHAPE_ORDER: Record<CardShape, number> = { circle: 0, triangle: 1, cross: 2, square: 3, star: 4, whot: 5 };

function buildDeck(): WhotCard[] {
  const deck: WhotCard[] = [];
  for (const shape of SHAPES) {
    for (const number of RANKS[shape]) deck.push({ id: deck.length, shape, number });
  }
  for (let copy = 0; copy < 5; copy += 1) deck.push({ id: deck.length, shape: "whot", number: 20 });
  return deck;
}

export const DECK: readonly WhotCard[] = buildDeck();
export const PACK_SIZE = DECK.length;

export function seatsForCount(count: number): Seat[] {
  return count === 4 ? [...SEATS] : ["pink", "lime"];
}

export function findCard(shape: CardShape, number: number, copy = 0): number {
  const found = DECK.filter((card) => card.shape === shape && card.number === number)[copy];
  if (!found) throw new WhotError("state", "That card is not in the pack.");
  return found.id;
}

export function effectName(id: number): string | null {
  const card = DECK[id];
  if (!card) return null;
  if (card.shape === "whot") return "Call a shape";
  if (card.number === 1) return "Hold on";
  if (card.number === 2) return "Pick two";
  if (card.number === 5) return "Pick three";
  if (card.number === 8) return card.shape === "star" ? "Skip two" : "Suspension";
  if (card.number === 14) return "General market";
  return null;
}

export function shapeLabel(shape: CardShape): string {
  if (shape === "whot") return "Whot";
  return shape.charAt(0).toUpperCase() + shape.slice(1);
}

export function createGame(seats: readonly Seat[], random: () => number = Math.random): WhotState {
  const order = seatOrder(seats);
  const deck = shuffle(DECK.map((card) => card.id), random);
  const hands = emptyHands();
  let cursor = 0;
  for (let round = 0; round < 5; round += 1) {
    for (const seat of order) {
      const id = deck[cursor];
      if (id === undefined) throw new WhotError("state", "The pack ran out while dealing.");
      hands[seat].push(id);
      cursor += 1;
    }
  }
  const opened = turnUp(deck.slice(cursor), random);
  return {
    seats: order,
    hands,
    pile: [opened.top],
    market: opened.market,
    turn: 0,
    call: null,
    pending: null,
    phase: "playing",
    winner: null,
  };
}

export function loadState(input: {
  seats: readonly Seat[];
  hands: Partial<Record<Seat, readonly number[]>>;
  pile: readonly number[];
  market: readonly number[];
  turn: Seat;
  call?: Shape | null;
  pending?: Penalty | null;
}): WhotState {
  const seats = seatOrder(input.seats);
  if (!seats.includes(input.turn)) throw new WhotError("state", "That seat is not at this table.");
  const hands = emptyHands();
  const seen = new Set<number>();
  const claim = (id: number) => {
    if (!DECK[id] || seen.has(id)) throw new WhotError("state", "The pack was dealt twice, or a card is missing.");
    seen.add(id);
  };
  for (const seat of SEATS) {
    for (const id of input.hands[seat] ?? []) {
      claim(id);
      hands[seat].push(id);
    }
  }
  for (const id of [...input.pile, ...input.market]) claim(id);
  if (input.pile.length === 0) throw new WhotError("state", "The pile needs a card.");
  return {
    seats,
    hands,
    pile: [...input.pile],
    market: [...input.market],
    turn: seats.indexOf(input.turn),
    call: input.call ?? null,
    pending: input.pending ? { ...input.pending } : null,
    phase: "playing",
    winner: null,
  };
}

export function turnSeat(state: WhotState): Seat {
  const seat = state.seats[state.turn];
  if (!seat) throw new WhotError("state", "The turn pointer is off the table.");
  return seat;
}

export function legalActions(state: WhotState): WhotAction[] {
  if (state.phase !== "playing") return [];
  return choices(state.hands[turnSeat(state)] ?? [], topOf(state), state.call, state.pending);
}

export function legalFromView(view: Pick<WhotView, "hand" | "top" | "call" | "pending">): WhotAction[] {
  return choices(view.hand, view.top, view.call, view.pending);
}

export function act(state: WhotState, action: WhotAction, random: () => number = Math.random): WhotStep {
  if (state.phase !== "playing") throw new WhotError("phase", "This hand is already over.");
  if (!legalActions(state).some((candidate) => sameAction(candidate, action))) {
    throw new WhotError("action", "That card cannot be played now.");
  }
  const next = clone(state);
  const seat = turnSeat(next);
  const events: WhotEvent[] = [];
  if (action.type === "market") {
    const amount = next.pending?.amount ?? 1;
    const drawn = drawCards(next, amount, random);
    next.hands[seat].push(...drawn);
    next.pending = null;
    events.push({ type: "drawn", seat, count: drawn.length });
    advance(next, 1);
    return { state: next, events };
  }
  const card = DECK[action.card];
  if (!card) throw new WhotError("action", "That card is not in the pack.");
  next.hands[seat] = next.hands[seat].filter((id) => id !== action.card);
  next.pile.push(action.card);
  events.push(action.call ? { type: "played", seat, card: action.card, call: action.call } : { type: "played", seat, card: action.card });
  resolve(next, seat, card, action.call, random, events);
  if (next.hands[seat].length === 0) {
    next.phase = "won";
    next.winner = seat;
    next.pending = null;
    events.push({ type: "won", winner: seat });
  }
  return { state: next, events };
}

/** What a spectator may see. Counts and the table are public. Hands stay hidden. */
export function publicView(state: WhotState): WhotView {
  const counts = emptyCounts();
  for (const seat of state.seats) counts[seat] = state.hands[seat].length;
  return {
    seats: state.seats,
    you: state.seats[0],
    hand: [],
    counts,
    top: topOf(state),
    market: state.market.length,
    turn: turnSeat(state),
    call: state.call,
    pending: state.pending ? { ...state.pending } : null,
    phase: state.phase,
    winner: state.winner,
  };
}

export function viewFor(state: WhotState, you: Seat): WhotView {
  if (!state.seats.includes(you)) throw new WhotError("state", "That seat is not at this table.");
  const counts = emptyCounts();
  for (const seat of state.seats) counts[seat] = state.hands[seat].length;
  return {
    seats: state.seats,
    you,
    hand: [...state.hands[you]].sort(compareCards),
    counts,
    top: topOf(state),
    market: state.market.length,
    turn: turnSeat(state),
    call: state.call,
    pending: state.pending ? { ...state.pending } : null,
    phase: state.phase,
    winner: state.winner,
  };
}

function choices(hand: readonly number[], top: number | null, call: Shape | null, pending: Penalty | null): WhotAction[] {
  const actions: WhotAction[] = [];
  for (const id of hand) {
    const card = DECK[id];
    if (!card) continue;
    if (pending) {
      if (card.number === pending.defend) actions.push({ type: "play", card: id });
      continue;
    }
    if (!canPlay(card, top, call)) continue;
    if (card.shape === "whot") {
      for (const shape of SHAPES) actions.push({ type: "play", card: id, call: shape });
    } else actions.push({ type: "play", card: id });
  }
  actions.push({ type: "market" });
  return actions;
}

function canPlay(card: WhotCard, top: number | null, call: Shape | null): boolean {
  if (card.shape === "whot") return true;
  if (call) return card.shape === call;
  if (top === null) return true;
  const up = DECK[top];
  if (!up || up.shape === "whot") return true;
  return card.shape === up.shape || card.number === up.number;
}

function resolve(state: WhotState, seat: Seat, card: WhotCard, call: Shape | undefined, random: () => number, events: WhotEvent[]) {
  if (card.shape === "whot") {
    state.call = call ?? "circle";
    state.pending = null;
    advance(state, 1);
    return;
  }
  state.call = null;
  if (card.number === 1) {
    state.pending = null;
    return;
  }
  if (card.number === 2 || card.number === 5) {
    const defend = card.number;
    const add = defend === 2 ? 2 : 3;
    const stacked = state.pending?.defend === defend ? state.pending.amount + add : add;
    state.pending = { defend, amount: stacked };
    advance(state, 1);
    return;
  }
  state.pending = null;
  if (card.number === 8) {
    advance(state, 1 + (card.shape === "star" ? 2 : 1));
    return;
  }
  if (card.number === 14) {
    for (const other of state.seats) {
      if (other === seat) continue;
      const drawn = drawCards(state, 1, random);
      state.hands[other].push(...drawn);
      events.push({ type: "drawn", seat: other, count: drawn.length });
    }
    return;
  }
  advance(state, 1);
}

function drawCards(state: WhotState, amount: number, random: () => number): number[] {
  const drawn: number[] = [];
  for (let count = 0; count < amount; count += 1) {
    refill(state, random);
    const id = state.market.pop();
    if (id === undefined) break;
    drawn.push(id);
  }
  return drawn;
}

function refill(state: WhotState, random: () => number) {
  if (state.market.length > 0 || state.pile.length < 2) return;
  const top = state.pile[state.pile.length - 1];
  if (top === undefined) return;
  state.market = shuffle(state.pile.slice(0, -1), random);
  state.pile = [top];
}

function turnUp(market: number[], random: () => number): { market: number[]; top: number } {
  const rest = [...market];
  const buried: number[] = [];
  while (rest.length > 0) {
    const up = rest.pop();
    if (up === undefined) break;
    if (!isAction(DECK[up]) || buried.length >= 16) return { market: shuffle([...rest, ...buried], random), top: up };
    buried.push(up);
  }
  const top = buried.pop();
  if (top === undefined) throw new WhotError("state", "The pack is empty.");
  return { market: shuffle(buried, random), top };
}

function isAction(card: WhotCard | undefined): boolean {
  if (!card) return false;
  return card.shape === "whot" || card.number === 1 || card.number === 2 || card.number === 5 || card.number === 8 || card.number === 14;
}

function advance(state: WhotState, steps: number) {
  state.turn = (state.turn + steps) % state.seats.length;
}

function topOf(state: WhotState): number | null {
  return state.pile[state.pile.length - 1] ?? null;
}

function seatOrder(seats: readonly Seat[]): Seat[] {
  if (seats.length !== 2 && seats.length !== 4) throw new WhotError("state", "Whot is played by two or four.");
  if (new Set(seats).size !== seats.length) throw new WhotError("state", "Each player needs their own seat.");
  for (const seat of seats) {
    if (!SEATS.includes(seat)) throw new WhotError("state", "That seat is not at a Whot table.");
  }
  return [...seats];
}

function emptyHands(): Record<Seat, number[]> {
  return { pink: [], cyan: [], lime: [], gold: [] };
}

function emptyCounts(): Record<Seat, number> {
  return { pink: 0, cyan: 0, lime: 0, gold: 0 };
}

function clone(state: WhotState): WhotState {
  const hands = emptyHands();
  for (const seat of SEATS) hands[seat] = [...state.hands[seat]];
  return {
    ...state,
    hands,
    pile: [...state.pile],
    market: [...state.market],
    pending: state.pending ? { ...state.pending } : null,
  };
}

function shuffle(ids: readonly number[], random: () => number): number[] {
  const next = [...ids];
  for (let index = next.length - 1; index > 0; index -= 1) {
    const swap = Math.min(index, Math.max(0, Math.floor(random() * (index + 1))));
    const current = next[index];
    const other = next[swap];
    if (current === undefined || other === undefined) continue;
    next[index] = other;
    next[swap] = current;
  }
  return next;
}

function compareCards(left: number, right: number): number {
  const a = DECK[left];
  const b = DECK[right];
  if (!a || !b) return left - right;
  const shape = SHAPE_ORDER[a.shape] - SHAPE_ORDER[b.shape];
  if (shape !== 0) return shape;
  return a.number - b.number;
}

function sameAction(left: WhotAction, right: WhotAction): boolean {
  if (left.type !== right.type) return false;
  if (left.type === "market" || right.type === "market") return left.type === right.type;
  return left.card === right.card && left.call === right.call;
}
