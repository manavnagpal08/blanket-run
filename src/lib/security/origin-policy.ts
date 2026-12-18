/** Validate a configured external origin without trusting forwarded request headers. */
export function parseHttpsOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    if (["localhost", "127.0.0.1", "[::1]", "::1"].includes(url.hostname.toLowerCase())) return null;
    return url.origin;
  } catch { return null; }
}

/** A mutation origin must exactly match a trusted, preconfigured HTTPS origin. */
export function matchesHttpsOrigin(configured: string | undefined, supplied: string | null): boolean {
  const trusted = parseHttpsOrigin(configured);
  return !!trusted && supplied === trusted;
}
