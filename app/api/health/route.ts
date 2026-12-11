import { NextResponse, connection } from "next/server";

import { DEFAULT_FEEDS } from "@/lib/default-feeds";
import { checkFeeds } from "@/lib/server/feed-fetcher";

/**
 * GET /api/health
 *
 * Diagnostic : indique, pour chaque journal par défaut, si son flux RSS est
 * joignable depuis le serveur et combien d'articles il contient. S'appuie sur
 * le cache des flux (10 min) : un appel répété ne sollicite pas les journaux.
 */

export const maxDuration = 30;

export async function GET() {
  // Toujours exécuté à la demande, jamais prérendu au build.
  await connection();

  const statuses = await checkFeeds(DEFAULT_FEEDS.map((feed) => feed.url));
  const feeds = DEFAULT_FEEDS.map((feed, index) => ({
    id: feed.id,
    name: feed.name,
    ...statuses[index],
  }));

  return NextResponse.json(
    {
      ok: feeds.every((feed) => feed.ok),
      available: feeds.filter((feed) => feed.ok).length,
      total: feeds.length,
      region: process.env.VERCEL_REGION ?? null,
      checkedAt: new Date().toISOString(),
      feeds,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
