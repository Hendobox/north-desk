const LOCAL_ROOM = "http://127.0.0.1:4010";

/**
 * On this computer, tables stay on port 4010.
 * On a hosted site, the phone uses that site's own address, so the page and the tables share one link.
 */
export function roomUrl(): string {
  const configured = process.env.EXPO_PUBLIC_LUDO_URL?.trim();
  if (configured) return configured.replace(/\/$/, "");
  if (typeof window !== "undefined") {
    const name = window.location.hostname;
    if (name !== "localhost" && name !== "127.0.0.1") return window.location.origin;
  }
  return LOCAL_ROOM;
}
