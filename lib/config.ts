import {
  DEFAULT_EUROPRESSE_URL,
  DEFAULT_EZPROXY_PREFIX,
  LEGACY_EUROPRESSE_URLS,
  isValidPortalUrl,
} from "./bnf-resolver";
import { getDefaultFeeds } from "./default-feeds";
import { hashString, slugify } from "./text";
import {
  FEED_CATEGORIES,
  type AccessType,
  type Article,
  type FeedCategory,
  type FeedSource,
} from "./types";

/**
 * Configuration utilisateur, entièrement stockée dans le `localStorage`
 * et exportable / importable au format JSON.
 */

export const CONFIG_STORAGE_KEY = "presse-bnf:config";
export const CONFIG_VERSION = 1;

/**
 * Délais proposés (en heures) avant d'afficher un article à ouvrir dans
 * Europresse : la base reprend surtout les éditions imprimées, avec plusieurs
 * heures de décalage sur le site du journal.
 */
export const EUROPRESSE_DELAYS = [0, 6, 12, 24] as const;
export type EuropresseDelay = (typeof EUROPRESSE_DELAYS)[number];
/** En deçà de cet âge, un article Europresse porte un repère « récent ». */
export const RECENT_HINT_HOURS = 12;
export const EXPORT_APP_ID = "presse-bnf";

/** Les marques « lu » plus anciennes sont oubliées (les flux ne remontent pas si loin). */
const READ_RETENTION_MS = 60 * 24 * 60 * 60 * 1000;
const MAX_READ_ENTRIES = 5000;
const MAX_FAVORITES = 1000;
const MAX_FEEDS = 50;

export interface AppConfig {
  version: typeof CONFIG_VERSION;
  feeds: FeedSource[];
  /** URL du portail Europresse (via le proxy BnF). */
  europresseUrl: string;
  /** Préfixe EZproxy pour l'accès direct. */
  ezproxyPrefix: string;
  /** Masque les articles Europresse plus récents que ce délai (heures, 0 = tout afficher). */
  europresseDelayHours: EuropresseDelay;
  /** Articles lus : identifiant → date de lecture (ms). */
  readArticles: Record<string, number>;
  /** Favoris : identifiant → copie de l'article. */
  favorites: Record<string, Article>;
}

export function createDefaultConfig(): AppConfig {
  return {
    version: CONFIG_VERSION,
    feeds: getDefaultFeeds(),
    europresseUrl: DEFAULT_EUROPRESSE_URL,
    ezproxyPrefix: DEFAULT_EZPROXY_PREFIX,
    europresseDelayHours: 0,
    readArticles: {},
    favorites: {},
  };
}

/* -------------------------------------------------------------------------- */
/*                                 Validation                                 */
/* -------------------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function asString(value: unknown, maxLength = 2048): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function asCategory(value: unknown): FeedCategory {
  return FEED_CATEGORIES.includes(value as FeedCategory) ? (value as FeedCategory) : "Nationale";
}

function asAccessType(value: unknown): AccessType {
  return value === "ezproxy_direct" ? "ezproxy_direct" : "europresse";
}

/** Identifiant unique pour un nouveau flux. */
export function createFeedId(name: string, url: string): string {
  return `${slugify(name)}-${hashString(url).slice(0, 5)}`;
}

function sanitizeFeed(value: unknown): FeedSource | null {
  if (!isRecord(value)) return null;
  const url = asString(value.url);
  const name = asString(value.name, 80);
  if (!name || !isHttpUrl(url)) return null;
  return {
    id: asString(value.id, 80) || createFeedId(name, url),
    name,
    url,
    category: asCategory(value.category),
    accessType: asAccessType(value.accessType),
    enabled: value.enabled !== false,
    ...(value.custom === true ? { custom: true } : {}),
  };
}

function sanitizeFeeds(value: unknown): FeedSource[] {
  const defaults = getDefaultFeeds();
  if (!Array.isArray(value)) return defaults;

  const feeds: FeedSource[] = [];
  const ids = new Set<string>();
  const urls = new Set<string>();
  for (const raw of value) {
    let feed = sanitizeFeed(raw);
    if (!feed) continue;
    const reference = defaults.find((d) => d.id === feed?.id);
    if (reference) {
      // Journal par défaut : URL, nom et catégorie suivent le code de l'application
      // (corrections futures) ; seuls l'activation et le mode d'accès sont personnels.
      feed = { ...reference, enabled: feed.enabled, accessType: feed.accessType };
    } else {
      feed.custom = true;
    }
    if (ids.has(feed.id) || urls.has(feed.url)) continue;
    ids.add(feed.id);
    urls.add(feed.url);
    feeds.push(feed);
    if (feeds.length >= MAX_FEEDS) break;
  }

  // Les journaux par défaut ne peuvent pas être supprimés (seulement désactivés) :
  // ceux qui manquent sont des nouveautés à ajouter.
  for (const feed of defaults) {
    if (!ids.has(feed.id) && !urls.has(feed.url)) feeds.push(feed);
  }
  return feeds;
}

function sanitizeReadArticles(value: unknown, now: number): Record<string, number> {
  if (!isRecord(value)) return {};
  const entries = Object.entries(value)
    .filter(
      (entry): entry is [string, number] =>
        typeof entry[1] === "number" &&
        Number.isFinite(entry[1]) &&
        entry[0].length > 0 &&
        entry[0].length <= 64 &&
        now - entry[1] < READ_RETENTION_MS,
    )
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_READ_ENTRIES);
  return Object.fromEntries(entries);
}

function sanitizeArticle(value: unknown): Article | null {
  if (!isRecord(value)) return null;
  const id = asString(value.id, 64);
  const title = asString(value.title, 500);
  const link = asString(value.link);
  if (!id || !title || !isHttpUrl(link)) return null;
  const image = asString(value.image);
  const publishedAt = asString(value.publishedAt, 40);
  return {
    id,
    title,
    link,
    description: asString(value.description, 1000),
    image: image && isHttpUrl(image) ? image : null,
    publishedAt: publishedAt && !Number.isNaN(Date.parse(publishedAt)) ? publishedAt : null,
    feedUrl: asString(value.feedUrl),
    feedTitle: asString(value.feedTitle, 200) || null,
    feedId: asString(value.feedId, 80),
    source: asString(value.source, 80) || "Presse",
    category: asCategory(value.category),
    accessType: asAccessType(value.accessType),
  };
}

function sanitizeFavorites(value: unknown): Record<string, Article> {
  if (!isRecord(value)) return {};
  const favorites: Record<string, Article> = {};
  let count = 0;
  for (const raw of Object.values(value)) {
    const article = sanitizeArticle(raw);
    if (!article) continue;
    favorites[article.id] = article;
    if (++count >= MAX_FAVORITES) break;
  }
  return favorites;
}

function asEuropresseDelay(value: unknown): EuropresseDelay {
  return EUROPRESSE_DELAYS.find((delay) => delay === value) ?? 0;
}

/** L'article est-il trop récent pour être affiché, compte tenu du délai choisi ? */
export function isTooRecentForEuropresse(
  article: Pick<Article, "accessType" | "publishedAt">,
  delayHours: number,
  now: number,
): boolean {
  if (!delayHours || !now || article.accessType !== "europresse" || !article.publishedAt) return false;
  const published = Date.parse(article.publishedAt);
  return !Number.isNaN(published) && now - published < delayHours * 3600_000;
}

/** Valide et complète une configuration de provenance quelconque. */
export function sanitizeConfig(value: unknown, now = Date.now()): AppConfig {
  if (!isRecord(value)) return createDefaultConfig();
  const europresseUrl = asString(value.europresseUrl);
  const ezproxyPrefix = asString(value.ezproxyPrefix);
  return {
    version: CONFIG_VERSION,
    feeds: sanitizeFeeds(value.feeds),
    europresseUrl:
      isValidPortalUrl(europresseUrl) && !LEGACY_EUROPRESSE_URLS.includes(europresseUrl)
        ? europresseUrl
        : DEFAULT_EUROPRESSE_URL,
    ezproxyPrefix: isValidPortalUrl(ezproxyPrefix) ? ezproxyPrefix : DEFAULT_EZPROXY_PREFIX,
    europresseDelayHours: asEuropresseDelay(value.europresseDelayHours),
    readArticles: sanitizeReadArticles(value.readArticles, now),
    favorites: sanitizeFavorites(value.favorites),
  };
}

/* -------------------------------------------------------------------------- */
/*                              Export / import                               */
/* -------------------------------------------------------------------------- */

export function serializeConfigForExport(config: AppConfig, now = new Date()): string {
  return JSON.stringify(
    {
      app: EXPORT_APP_ID,
      exportedAt: now.toISOString(),
      ...config,
    },
    null,
    2,
  );
}

export function exportFileName(now = new Date()): string {
  return `presse-bnf-configuration-${now.toISOString().slice(0, 10)}.json`;
}

/**
 * Lit un fichier de configuration exporté.
 * @throws {Error} avec un message en français si le fichier est invalide.
 */
export function parseImportedConfig(text: string): AppConfig {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Le fichier n'est pas un JSON valide.");
  }
  if (!isRecord(data)) {
    throw new Error("Le fichier ne contient pas de configuration.");
  }
  if (data.app !== undefined && data.app !== EXPORT_APP_ID) {
    throw new Error("Ce fichier ne provient pas de Presse BnF.");
  }
  if (!Array.isArray(data.feeds)) {
    throw new Error("La liste des flux est absente du fichier.");
  }
  return sanitizeConfig(data);
}
