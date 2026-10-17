import type { GameId } from "@/lib/games";

export const GAME_RULES: Record<GameId, readonly string[]> = {
  ludo: [
    "Two players sit opposite. Four players sit pink, cyan, lime, then gold.",
    "Each player has four tokens. A token leaves the yard only on a 6, and lands on its own start.",
    "Count that many squares around the ring. Reaching the center takes the exact number.",
    "Starts and stars are safe. Landing anywhere else occupied sends every opponent token there back to the yard. Your own tokens may stack.",
    "A 6 gives another roll. The third 6 in a row is forfeited. A 6 no token can use passes the turn.",
    "The first player to bring all four tokens to the center wins.",
    "You have 20 seconds. After that, the bot plays your seat.",
  ],
  chess: [
    "White moves first. You play white.",
    "Pieces move as in standard chess. Pawns promote, capture en passant, and the king castles when the path is clear and safe.",
    "A move that leaves your own king in check is illegal. No legal move while in check is checkmate. No legal move otherwise is stalemate.",
    "The game is a draw after fifty moves without a capture or a pawn move, when the same position repeats three times, or when neither side has enough material to mate.",
    "You have 20 seconds. After that, the bot plays your seat.",
  ],
  whot: [
    "The pack has 54 cards. Each player is dealt five. Match the shape or the number, or play a Whot and call the next shape.",
    "1 Hold on: you play again.",
    "2 Pick two: the next player plays a 2 or draws two. Further 2s add up.",
    "5 Pick three: the same, with 5s.",
    "8 Suspension: the next player is skipped. A star 8 skips two players.",
    "14 General market: everyone else draws one, and you play again.",
    "A Whot does not answer a pick two or a pick three. You may go to market even when you can play a card.",
    "The first player with no cards wins. Opponents see how many cards you hold, not which ones.",
    "You have 20 seconds. After that, the bot plays your seat.",
  ],
  draft: [
    "The board is 10 by 10, and play is on the dark squares. Each side has 20 men. White moves first. You play white.",
    "A man steps one square diagonally forward. A king flies any number of empty squares.",
    "A capture jumps an enemy onto an empty square beyond. Men capture forward and backward. Kings fly into the capture.",
    "A capture is compulsory, and the sequence has to be finished. If several captures are open, you may choose any complete one.",
    "A man becomes a king only when the move ends on the last rank.",
    "A side with no pieces, or no legal move, loses. After 25 turns with only kings and no capture, the game is a draw.",
    "You have 20 seconds. After that, the bot plays your seat.",
  ],
};
