/**
 * Types partagés entre le client et la route API.
 */

export const FEED_CATEGORIES = [
  "Nationale",
  "Économie",
  "Investigation",
  "Régionale",
  "International",
  "Sport",
] as const;

export type FeedCategory = (typeof FEED_CATEGORIES)[number];

/**
 * - `europresse` : l'article est retrouvé dans Europresse (via le proxy BnF)
 *   en collant son titre dans le moteur de recherche.
 * - `ezproxy_direct` : le site du journal est directement accessible au
 *   travers du proxy EZproxy de la BnF.
 */
export type AccessType = "europresse" | "ezproxy_direct";

export interface FeedSource {
  id: string;
  name: string;
  url: string;
  category: FeedCategory;
  accessType: AccessType;
  enabled: boolean;
  /** `true` pour les flux ajoutés par l'utilisateur. */
  custom?: boolean;
}

/** Article tel que renvoyé par la route `POST /api/feeds`. */
export interface FeedItem {
  /** Identifiant stable dérivé de l'URL normalisée de l'article. */
  id: string;
  title: string;
  link: string;
  /** Chapô en texte brut (balises HTML supprimées). */
  description: string;
  image: string | null;
  /** Date de publication au format ISO 8601, si connue. */
  publishedAt: string | null;
  /** URL du flux d'origine (telle qu'envoyée par le client). */
  feedUrl: string;
  /** Titre du canal RSS, utile pour les flux personnalisés. */
  feedTitle: string | null;
}

/** Article enrichi côté client avec les informations du journal. */
export interface Article extends FeedItem {
  feedId: string;
  source: string;
  category: FeedCategory;
  accessType: AccessType;
}

export interface FeedError {
  url: string;
  message: string;
}

export interface FeedsRequestBody {
  urls: string[];
  /** Ignore le cache serveur (bouton « Actualiser »). */
  force?: boolean;
}

export interface FeedsResponseBody {
  items: FeedItem[];
  errors: FeedError[];
  fetchedAt: string;
}
