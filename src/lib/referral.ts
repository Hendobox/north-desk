/** Share links. EXPO_PUBLIC_APP_URL wins. A hosted page uses its own origin. Local dev uses port 8081. */
export function referralBaseUrl(): string {
  const configured = process.env.EXPO_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/$/, "");
  if (typeof window !== "undefined") {
    const name = window.location.hostname;
    if (name && name !== "localhost" && name !== "127.0.0.1") return window.location.origin;
  }
  return "http://localhost:8081";
}

export function referralLink(code: string): string {
  return `${referralBaseUrl()}/r/${code}`;
}

export function referralShareMessage(code: string): string {
  return `Play Arenathron with me. Use my code ${code}. ${referralLink(code)}`;
}
