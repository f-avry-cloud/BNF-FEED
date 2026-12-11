import { NextResponse, connection, type NextRequest } from "next/server";

import { DEFAULT_FEEDS } from "@/lib/default-feeds";
import { checkFeeds } from "@/lib/server/feed-fetcher";
import { normalizeFeedUrls } from "@/lib/server/feed-urls";

/**
 * GET /api/health
 *
 * Diagnostic : indique, pour chaque journal par défaut, si son flux RSS est
 * joignable depuis le serveur et combien d'articles il contient. S'appuie sur
 * le cache des flux (10 min) : un appel répété ne sollicite pas les journaux.
 *
 * GET /api/health?url=…&url=… vérifie à la place les flux indiqués
 * (20 au maximum), par exemple avant d'ajouter un flux personnalisé.
 */

export const maxDuration = 30;

const MAX_CHECKED_URLS = 20;

export async function GET(request: NextRequest) {
  // Toujours exécuté à la demande, jamais prérendu au build.
  await connection();

  const requested = request.nextUrl.searchParams.getAll("url");
  let targets: { id: string | null; name: string | null; url: string }[];

  if (requested.length > 0) {
    const urls = normalizeFeedUrls(requested);
    if (urls.length === 0) {
      return NextResponse.json({ error: "Aucune URL http(s) valide." }, { status: 400 });
    }
    if (urls.length > MAX_CHECKED_URLS) {
      return NextResponse.json(
        { error: `Trop de flux (maximum ${MAX_CHECKED_URLS}).` },
        { status: 400 },
      );
    }
    targets = urls.map((url) => ({ id: null, name: null, url }));
  } else {
    targets = DEFAULT_FEEDS.map(({ id, name, url }) => ({ id, name, url }));
  }

  const statuses = await checkFeeds(targets.map((target) => target.url));
  const feeds = targets.map((target, index) => ({
    id: target.id,
    name: target.name,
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
