/** Longueur maximale acceptée pour l'URL d'un flux. */
export const MAX_FEED_URL_LENGTH = 2048;

/**
 * Valide et dédoublonne une liste d'URLs de flux : seules les chaînes
 * http(s) bien formées sont gardées, dans leur ordre d'origine.
 */
export function normalizeFeedUrls(values: unknown[]): string[] {
  const unique = new Set<string>();
  for (const value of values) {
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > MAX_FEED_URL_LENGTH) continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") unique.add(trimmed);
    } catch {
      // URL invalide : ignorée.
    }
  }
  return [...unique];
}
