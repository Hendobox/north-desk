export const livePlayers = {
  top: [
    { name: "Zuri", detail: "Pink · 1 home", tone: "pink" as const, avatar: "zuri" as const },
    { name: "Tobi", detail: "Cyan · 2 home", tone: "cyan" as const, avatar: "tobi" as const },
  ],
  bottom: [
    { name: "Emeka", detail: "Gold · 1 home", tone: "gold" as const, avatar: "emeka" as const },
    { name: "You", detail: "Lime · 3 home", tone: "lime" as const, active: true },
  ],
};

export const hintLines = [
  "Bring a second token out before you chase.",
  "A six lets you open, then move another token.",
  "Safe squares sit on the coloured path.",
];

export const reactionEmojis = ["👏", "🔥", "😂", "🎉", "💜"] as const;
