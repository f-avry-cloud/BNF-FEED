import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import Parser from "rss-parser";

import { hashString, stripHtml, truncate } from "../text";
import type { FeedError, FeedItem, FeedsResponseBody } from "../types";

/**
 * Récupération et normalisation des flux RSS publics, côté serveur uniquement.
 *
 * - chaque flux est récupéré en parallèle avec un délai maximal de 8 s ;
 * - les réponses sont mises en cache en mémoire pendant 10 minutes (Map + TTL),
 *   les échecs pendant 2 minutes ;
 * - seules des URLs http(s) publiques sont autorisées (protection SSRF).
 */

export const FEED_TIMEOUT_MS = 8_000;
export const CACHE_TTL_MS = 10 * 60 * 1000;
/** Âge minimal d'une entrée avant qu'un rafraîchissement forcé ne l'ignore. */
const FORCE_REFRESH_MIN_AGE_MS = 30 * 1000;
/** Durée pendant laquelle une copie périmée peut servir de secours en cas d'erreur. */
const STALE_IF_ERROR_MS = 24 * 60 * 60 * 1000;
/**
 * Un échec est mémorisé brièvement : un flux en panne (ou trop lent) ne doit
 * pas imposer 8 s d'attente à chaque rechargement.
 */
const ERROR_TTL_MS = 2 * 60 * 1000;
const MAX_CACHE_ENTRIES = 200;
const MAX_FEED_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 4;
const MAX_ITEMS_PER_FEED = 60;
/** Articles examinés par flux : les plus récents d'entre eux sont gardés. */
const MAX_PARSED_ITEMS = 200;
const MAX_TOTAL_ITEMS = 800;
const MAX_DESCRIPTION_LENGTH = 420;

const USER_AGENT = "Mozilla/5.0 (compatible; PresseBnF/1.0; lecteur RSS personnel)";
const BOM = String.fromCharCode(0xfeff);

/** En développement, les flux locaux (127.0.0.1, réseau privé) sont autorisés. */
const ALLOW_PRIVATE_NETWORK = process.env.NODE_ENV !== "production";

export class FeedFetchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FeedFetchError";
  }
}

/* -------------------------------------------------------------------------- */
/*                                   Cache                                    */
/* -------------------------------------------------------------------------- */

interface CacheEntry {
  items: FeedItem[];
  storedAt: number;
}

interface ErrorEntry {
  error: unknown;
  storedAt: number;
}

const cache = new Map<string, CacheEntry>();
const errorCache = new Map<string, ErrorEntry>();
const inflight = new Map<string, Promise<FeedItem[]>>();

/** Insère une entrée en évinçant les plus anciennes (la Map conserve l'ordre d'insertion). */
function boundedSet<T>(map: Map<string, T>, key: string, value: T): void {
  map.delete(key);
  map.set(key, value);
  while (map.size > MAX_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

/* -------------------------------------------------------------------------- */
/*                           Sécurité réseau (SSRF)                           */
/* -------------------------------------------------------------------------- */

function isPrivateIPv4(address: string): boolean {
  const parts = address.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isPrivateAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return isPrivateIPv4(address);
  if (version === 6) {
    const lower = address.toLowerCase();
    if (lower === "::" || lower === "::1") return true;
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIPv4(mapped[1]);
    return /^(f[cd]|fe[89ab]|ff)/.test(lower);
  }
  return true;
}

async function assertPublicUrl(url: URL): Promise<void> {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new FeedFetchError("Protocole non autorisé (http ou https uniquement)");
  }
  if (url.username || url.password) {
    throw new FeedFetchError("Les identifiants dans l'URL ne sont pas autorisés");
  }
  if (ALLOW_PRIVATE_NETWORK) return;

  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    throw new FeedFetchError("Adresse réseau non autorisée");
  }

  let addresses: string[] = [];
  if (isIP(host)) {
    addresses = [host];
  } else {
    try {
      addresses = (await lookup(host, { all: true })).map((entry) => entry.address);
    } catch {
      // Résolution impossible : la requête échouera d'elle-même (ou passera
      // par un proxy sortant qui résout le nom).
      addresses = [];
    }
  }
  if (addresses.some(isPrivateAddress)) {
    throw new FeedFetchError("Adresse réseau non autorisée");
  }
}

/* -------------------------------------------------------------------------- */
/*                         Téléchargement et décodage                         */
/* -------------------------------------------------------------------------- */

async function readLimited(response: Response, limit: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) {
    throw new FeedFetchError("Flux trop volumineux");
  }
  if (!response.body) {
    return new Uint8Array(await response.arrayBuffer());
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => undefined);
      throw new FeedFetchError("Flux trop volumineux");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** Décode le flux selon l'encodage annoncé (en-tête HTTP ou prologue XML). */
function decodeFeed(bytes: Uint8Array, contentType: string | null): string {
  const fromHeader = contentType?.match(/charset\s*=\s*["']?([\w.:-]+)/i)?.[1];
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 512));
  const fromProlog = head.match(/<\?xml[^>]*encoding\s*=\s*["']([\w.:-]+)["']/i)?.[1];
  const charset = (fromHeader || fromProlog || "utf-8").toLowerCase();
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

async function downloadFeed(feedUrl: string, signal: AbortSignal): Promise<string> {
  let current: URL;
  try {
    current = new URL(feedUrl);
  } catch {
    throw new FeedFetchError("URL de flux invalide");
  }

  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    await assertPublicUrl(current);
    const response = await fetch(current, {
      method: "GET",
      redirect: "manual",
      signal,
      cache: "no-store",
      headers: {
        "User-Agent": USER_AGENT,
        Accept:
          "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5",
        "Accept-Language": "fr-FR,fr;q=0.9",
      },
    });

    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      await response.body?.cancel().catch(() => undefined);
      current = new URL(location, current);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new FeedFetchError(`Réponse HTTP ${response.status}`);
    }
    const bytes = await readLimited(response, MAX_FEED_BYTES);
    return decodeFeed(bytes, response.headers.get("content-type"));
  }
  throw new FeedFetchError("Trop de redirections");
}

/* -------------------------------------------------------------------------- */
/*                                  Analyse                                   */
/* -------------------------------------------------------------------------- */

interface MediaNode {
  $?: { url?: string; medium?: string; type?: string; width?: string; height?: string };
}

interface CustomItem {
  mediaContent?: MediaNode[];
  mediaThumbnail?: MediaNode[];
  mediaGroup?: { "media:content"?: MediaNode[]; "media:thumbnail"?: MediaNode[] };
  "content:encoded"?: string;
  description?: string;
  id?: string;
  /** Journal d'origine (`<source>`), présent dans les flux Google Actualités. */
  source?: string | { _?: string };
}

const parser: Parser<Record<string, unknown>, CustomItem> = new Parser({
  customFields: {
    item: [
      ["media:content", "mediaContent", { keepArray: true }],
      ["media:thumbnail", "mediaThumbnail", { keepArray: true }],
      ["media:group", "mediaGroup"],
      ["source", "source"],
    ],
  },
});

const TRACKING_PARAM = /^(utm_[a-z]+|xtor|xts|at_[a-z_]+|ns_[a-z_]+|fbclid|gclid|mc_cid|mc_eid)$/i;
const IMAGE_EXTENSION = /\.(jpe?g|png|webp|gif|avif)(\?|#|$)/i;

/** Supprime les paramètres de suivi (xtor, utm_…) et le fragment d'une URL. */
function cleanLink(raw: string, base: string): URL | null {
  try {
    const url = new URL(raw.trim(), base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    for (const key of [...url.searchParams.keys()]) {
      if (TRACKING_PARAM.test(key)) url.searchParams.delete(key);
    }
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

/** Clé de dédoublonnage : hôte sans `www.`, chemin sans `/` final, requête nettoyée. */
function dedupeKey(url: URL): string {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const path = url.pathname.replace(/\/+$/, "") || "/";
  return `${host}${path}${url.search}`;
}

function toText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "_" in value) {
    const inner = (value as { _: unknown })._;
    return typeof inner === "string" ? inner : "";
  }
  return "";
}

function normalizeImageUrl(raw: string | undefined, base: string): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim(), base);
    if (url.protocol === "http:") url.protocol = "https:";
    if (url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

function pickMedia(nodes: MediaNode[] | undefined): string | undefined {
  if (!Array.isArray(nodes)) return undefined;
  const candidates = nodes
    .map((node) => node?.$)
    .filter((attrs): attrs is NonNullable<MediaNode["$"]> => Boolean(attrs?.url))
    .filter(
      (attrs) =>
        attrs.medium === "image" ||
        attrs.type?.startsWith("image/") ||
        (!attrs.medium && !attrs.type) ||
        IMAGE_EXTENSION.test(attrs.url ?? ""),
    )
    .filter((attrs) => attrs.medium !== "video" && !attrs.type?.startsWith("video/"));
  if (candidates.length === 0) return undefined;
  // On privilégie la plus grande image disponible, dans la limite du raisonnable.
  candidates.sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0));
  const reasonable = candidates.find((attrs) => (Number(attrs.width) || 0) <= 1600);
  return (reasonable ?? candidates[0]).url;
}

function extractImage(item: CustomItem & Parser.Item, base: string): string | null {
  const enclosure = item.enclosure;
  if (
    enclosure?.url &&
    (enclosure.type?.startsWith("image/") || (!enclosure.type && IMAGE_EXTENSION.test(enclosure.url)))
  ) {
    return normalizeImageUrl(enclosure.url, base);
  }
  const media =
    pickMedia(item.mediaContent) ??
    pickMedia(item.mediaGroup?.["media:content"]) ??
    pickMedia(item.mediaThumbnail) ??
    pickMedia(item.mediaGroup?.["media:thumbnail"]);
  if (media) return normalizeImageUrl(media, base);

  const html = [item["content:encoded"], item.content, item.summary].map(toText).join(" ");
  const inline = html.match(/<img[^>]+src\s*=\s*["']([^"']+)["']/i)?.[1];
  return normalizeImageUrl(inline?.replace(/&amp;/g, "&"), base);
}

function parseDate(item: Parser.Item): string | null {
  const raw = item.isoDate ?? item.pubDate;
  if (!raw) return null;
  const time = Date.parse(raw);
  if (Number.isNaN(time)) return null;
  // Les dates « dans le futur » (fuseaux mal déclarés) sont ramenées à maintenant.
  return new Date(Math.min(time, Date.now())).toISOString();
}

/** Texte comparable : minuscules, lettres et chiffres seulement. */
function comparable(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Titre sans le nom du journal ajouté par un agrégateur
 * (Google Actualités : « Titre - Le Parisien »).
 */
function withoutSourceSuffix(title: string, source: string): string {
  if (!source) return title;
  for (const separator of [" - ", " | ", " – ", " — "]) {
    const suffix = `${separator}${source}`;
    if (title.length > suffix.length + 10 && title.endsWith(suffix)) return title.slice(0, -suffix.length).trim();
  }
  return title;
}

/**
 * Le chapô ne fait-il que répéter le titre ? (Google Actualités : « Titre  Le
 * Parisien » ; d'autres flux : titre recopié ou tronqué.)
 */
function echoesTitle(description: string, title: string, source: string): boolean {
  const d = comparable(description);
  const t = comparable(title);
  if (!d || !t) return !d;
  if (d === t || t.startsWith(d)) return true;
  const rest = d.startsWith(t) ? d.slice(t.length).trim() : null;
  return rest !== null && (rest === "" || rest === comparable(source));
}

/** Plus récents d'abord ; les articles sans date gardent leur ordre, à la fin. */
function newestFirst(items: FeedItem[]): FeedItem[] {
  const time = (item: FeedItem) => (item.publishedAt ? Date.parse(item.publishedAt) : Number.NEGATIVE_INFINITY);
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => time(b.item) - time(a.item) || a.index - b.index)
    .map(({ item }) => item);
}

/** Analyse un document RSS/Atom et le convertit en articles normalisés. */
export async function parseFeedXml(xml: string, feedUrl: string): Promise<FeedItem[]> {
  const source = xml.startsWith(BOM) ? xml.slice(1) : xml;
  let feed: Awaited<ReturnType<typeof parser.parseString>>;
  try {
    feed = await parser.parseString(source.trim());
  } catch {
    throw new FeedFetchError("Flux RSS illisible");
  }
  const feedTitle = stripHtml(toText(feed.title)) || null;
  const items: FeedItem[] = [];

  for (const item of (feed.items ?? []).slice(0, MAX_PARSED_ITEMS)) {
    const sourceName = stripHtml(toText(item.source));
    const title = withoutSourceSuffix(stripHtml(toText(item.title)), sourceName);
    const rawLink = toText(item.link) || (/^https?:\/\//i.test(toText(item.guid)) ? toText(item.guid) : "");
    const link = rawLink ? cleanLink(rawLink, feedUrl) : null;
    if (!title || !link) continue;

    const description = truncate(
      stripHtml(toText(item.content) || toText(item.summary) || toText(item["content:encoded"])),
      MAX_DESCRIPTION_LENGTH,
    );

    items.push({
      id: hashString(dedupeKey(link)),
      title,
      link: link.toString(),
      description: echoesTitle(description, title, sourceName) ? "" : description,
      image: extractImage(item, link.toString()),
      publishedAt: parseDate(item),
      feedUrl,
      feedTitle,
    });
  }
  // Certains flux (Google Actualités) ne sont pas classés par date : on garde
  // les plus récents plutôt que les premiers.
  return newestFirst(items).slice(0, MAX_ITEMS_PER_FEED);
}

/* -------------------------------------------------------------------------- */
/*                                Orchestration                               */
/* -------------------------------------------------------------------------- */

async function loadFeed(feedUrl: string): Promise<FeedItem[]> {
  const signal = AbortSignal.timeout(FEED_TIMEOUT_MS);
  const xml = await downloadFeed(feedUrl, signal);
  return parseFeedXml(xml, feedUrl);
}

/**
 * Renvoie les articles d'un flux, depuis le cache si possible.
 * Les requêtes simultanées sur un même flux sont mutualisées.
 */
export function getFeedItems(feedUrl: string, force = false): Promise<FeedItem[]> {
  const now = Date.now();
  // Un rafraîchissement forcé ignore les entrées de plus de 30 s (anti-rafale).
  const isUsable = (storedAt: number, ttl: number) =>
    now - storedAt < ttl && !(force && now - storedAt > FORCE_REFRESH_MIN_AGE_MS);

  const cached = cache.get(feedUrl);
  const stale = cached && now - cached.storedAt < STALE_IF_ERROR_MS ? cached : undefined;
  if (cached && isUsable(cached.storedAt, CACHE_TTL_MS)) return Promise.resolve(cached.items);

  const failure = errorCache.get(feedUrl);
  if (failure && isUsable(failure.storedAt, ERROR_TTL_MS)) {
    return stale ? Promise.resolve(stale.items) : Promise.reject(failure.error);
  }

  const pending = inflight.get(feedUrl);
  if (pending) return pending;

  const promise = loadFeed(feedUrl)
    .then((items) => {
      boundedSet(cache, feedUrl, { items, storedAt: Date.now() });
      errorCache.delete(feedUrl);
      return items;
    })
    .catch((error: unknown) => {
      boundedSet(errorCache, feedUrl, { error, storedAt: Date.now() });
      // Stale-if-error : mieux vaut des articles un peu anciens que rien.
      if (stale) return stale.items;
      throw error;
    })
    .finally(() => {
      inflight.delete(feedUrl);
    });

  inflight.set(feedUrl, promise);
  return promise;
}

function describeError(error: unknown): string {
  if (error instanceof FeedFetchError) return error.message;
  if (error instanceof Error) {
    if (error.name === "TimeoutError" || error.name === "AbortError") {
      return `Délai dépassé (${FEED_TIMEOUT_MS / 1000} s)`;
    }
    const cause = (error as Error & { cause?: { code?: string } }).cause;
    if (cause?.code === "ENOTFOUND") return "Serveur introuvable";
    if (cause?.code === "ECONNREFUSED") return "Connexion refusée";
    return "Flux inaccessible";
  }
  return "Erreur inconnue";
}

/**
 * Récupère plusieurs flux en parallèle, puis fusionne, dédoublonne (par URL)
 * et trie les articles par date décroissante.
 */
export async function aggregateFeeds(urls: string[], force = false): Promise<FeedsResponseBody> {
  const results = await Promise.allSettled(urls.map((url) => getFeedItems(url, force)));
  const all: FeedItem[] = [];
  const errors: FeedError[] = [];

  results.forEach((result, index) => {
    if (result.status === "fulfilled") {
      all.push(...result.value);
    } else {
      errors.push({ url: urls[index], message: describeError(result.reason) });
    }
  });

  all.sort((a, b) => {
    const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    return tb - ta;
  });

  const seen = new Set<string>();
  const items: FeedItem[] = [];
  for (const item of all) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
    if (items.length >= MAX_TOTAL_ITEMS) break;
  }

  return { items, errors, fetchedAt: new Date().toISOString() };
}

export interface FeedStatus {
  url: string;
  ok: boolean;
  items: number;
  /** Date du plus récent article, si connue. */
  latest: string | null;
  error: string | null;
}

/** État de chaque flux (utilise le même cache que `aggregateFeeds`). */
export async function checkFeeds(urls: string[]): Promise<FeedStatus[]> {
  const results = await Promise.allSettled(urls.map((url) => getFeedItems(url)));
  return results.map((result, index) => {
    if (result.status === "rejected") {
      return { url: urls[index], ok: false, items: 0, latest: null, error: describeError(result.reason) };
    }
    const latest = result.value
      .map((item) => item.publishedAt)
      .filter((date): date is string => Boolean(date))
      .sort()
      .at(-1);
    return { url: urls[index], ok: true, items: result.value.length, latest: latest ?? null, error: null };
  });
}
