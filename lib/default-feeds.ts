import type { FeedSource } from "./types";

/**
 * Flux RSS publics proposés par défaut.
 *
 * `accessType` détermine la manière d'ouvrir un article :
 * - `europresse` : recherche du titre dans Europresse via le proxy BnF ;
 * - `ezproxy_direct` : ouverture directe de l'article au travers d'EZproxy.
 */
export const DEFAULT_FEEDS: readonly FeedSource[] = [
  {
    id: "le-monde",
    name: "Le Monde",
    url: "https://www.lemonde.fr/rss/une.xml",
    category: "Nationale",
    accessType: "europresse",
    enabled: true,
  },
  {
    id: "les-echos",
    name: "Les Échos",
    url: "https://services.lesechos.fr/rss/les-echos-economie.xml",
    category: "Économie",
    accessType: "europresse",
    enabled: true,
  },
  {
    id: "le-figaro",
    name: "Le Figaro",
    url: "https://www.lefigaro.fr/rss/figaro_actualites.xml",
    category: "Nationale",
    accessType: "europresse",
    enabled: true,
  },
  {
    id: "liberation",
    name: "Libération",
    url: "https://www.liberation.fr/arc/outboundfeeds/rss-all/collection/accueil-une/?outputType=xml",
    category: "Nationale",
    accessType: "europresse",
    enabled: true,
  },
  {
    id: "courrier-international",
    name: "Courrier international",
    url: "https://www.courrierinternational.com/feed/all/rss.xml",
    category: "Nationale",
    accessType: "europresse",
    enabled: true,
  },
  {
    id: "mediapart",
    name: "Mediapart",
    url: "https://www.mediapart.fr/articles/feed",
    category: "Investigation",
    accessType: "ezproxy_direct",
    enabled: true,
  },
  {
    id: "arret-sur-images",
    name: "Arrêt sur images",
    url: "https://api.arretsurimages.net/api/public/rss/all-content",
    category: "Investigation",
    accessType: "ezproxy_direct",
    enabled: true,
  },
  {
    id: "ouest-france",
    name: "Ouest-France",
    url: "https://www.ouest-france.fr/rss/une",
    category: "Régionale",
    accessType: "europresse",
    enabled: true,
  },
  {
    id: "le-telegramme",
    name: "Le Télégramme",
    url: "https://www.letelegramme.fr/bretagne/rss.xml",
    category: "Régionale",
    accessType: "europresse",
    enabled: true,
  },
];

/** Copie profonde des flux par défaut, modifiable sans effet de bord. */
export function getDefaultFeeds(): FeedSource[] {
  return DEFAULT_FEEDS.map((feed) => ({ ...feed }));
}
