import { NextResponse } from "next/server";

import { aggregateFeeds } from "@/lib/server/feed-fetcher";
import { normalizeFeedUrls } from "@/lib/server/feed-urls";
import type { FeedsRequestBody } from "@/lib/types";

/**
 * POST /api/feeds
 *
 * Corps attendu : `{ "urls": string[], "force"?: boolean }`
 * Réponse : `{ items, errors, fetchedAt }` (voir `FeedsResponseBody`).
 *
 * Seuls des flux RSS publics sont récupérés. Aucune requête n'est faite vers
 * Europresse ni vers le proxy de la BnF.
 */

export const maxDuration = 30;

const MAX_URLS = 50;

type ParsedBody = { ok: true; urls: string[]; force: boolean } | { ok: false; error: string };

function parseBody(body: unknown): ParsedBody {
  if (!body || typeof body !== "object") {
    return { ok: false, error: "Corps de requête JSON attendu." };
  }
  const { urls, force } = body as Partial<FeedsRequestBody>;
  if (!Array.isArray(urls)) {
    return { ok: false, error: "Le champ « urls » doit être un tableau d'URLs." };
  }

  const unique = normalizeFeedUrls(urls);

  if (unique.length > MAX_URLS) {
    return { ok: false, error: `Trop de flux (maximum ${MAX_URLS}).` };
  }
  return { ok: true, urls: unique, force: force === true };
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }

  const parsed = parseBody(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const result = await aggregateFeeds(parsed.urls, parsed.force);
  return NextResponse.json(result, {
    headers: { "Cache-Control": "no-store" },
  });
}
