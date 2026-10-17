/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{js,jsx,ts,tsx}"],
  presets: [require("nativewind/preset")],
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: "#171033", deep: "#0c081c" },
        card: { DEFAULT: "#251b45", deep: "#1a1236" },
        field: { DEFAULT: "#342552", deep: "#261838" },
        lime: { DEFAULT: "#b3f36b", ink: "#193016" },
        violet: "#8857f2",
        mist: "#beb3d4",
        paper: "#fcfaff",
        gold: "#ffd36e",
        cyan: "#54d8e8",
        pink: "#f65ea9",
        track: "#4b3868",
        loss: "#ff8d9f",
        board: "#f6f0ff",
      },
      fontFamily: {
        display: ["Nunito_900Black"],
        "display-extra": ["Nunito_800ExtraBold"],
        body: ["Inter_400Regular"],
        semibold: ["Inter_600SemiBold"],
        bold: ["Inter_700Bold"],
        extrabold: ["Inter_800ExtraBold"],
      },
    },
  },
  plugins: [],
};
