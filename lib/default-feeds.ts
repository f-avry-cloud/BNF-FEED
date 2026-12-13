import type { FeedSource } from "./types";

/**
 * Flux Google Actualités limité aux articles d'un site, pour les journaux dont
 * le flux officiel est inutilisable : sans date (Le Parisien) ou refusé aux
 * lecteurs RSS hébergés (Le Soir, The Daily Telegraph). On n'y lit que le
 * titre, la date et le lien : l'article s'ouvre ensuite dans Europresse.
 *
 * Google renvoie au plus 100 articles, choisis par pertinence dans la période
 * demandée : pour un journal très prolifique, une période courte (`12h`) donne
 * les plus récents.
 */
function googleNewsFeed(site: string, language: string, country: string, period = "1d"): string {
  const params = new URLSearchParams({
    q: `site:${site} when:${period}`,
    hl: language,
    gl: country,
    ceid: `${country}:${language.split("-")[0]}`,
  });
  return `https://news.google.com/rss/search?${params.toString()}`;
}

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
    category: "International",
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
  {
    id: "la-croix",
    name: "La Croix",
    url: "https://www.la-croix.com/feeds/rss/site.xml",
    category: "Nationale",
    accessType: "europresse",
    enabled: true,
  },
  {
    id: "l-opinion",
    name: "L'Opinion",
    url: "https://www.lopinion.fr/index.rss",
    category: "Nationale",
    accessType: "europresse",
    enabled: true,
  },
  {
    id: "le-parisien",
    name: "Le Parisien",
    url: googleNewsFeed("leparisien.fr", "fr", "FR", "12h"),
    category: "Nationale",
    accessType: "europresse",
    enabled: true,
  },
  {
    id: "l-equipe",
    name: "L'Équipe",
    url: "https://dwh.lequipe.fr/api/edito/rss?path=/",
    category: "Sport",
    accessType: "europresse",
    enabled: true,
  },
  {
    id: "le-temps",
    name: "Le Temps",
    url: "https://www.letemps.ch/articles.rss",
    category: "International",
    accessType: "europresse",
    enabled: true,
  },
  {
    id: "le-soir",
    name: "Le Soir",
    url: googleNewsFeed("lesoir.be", "fr", "BE"),
    category: "International",
    accessType: "europresse",
    enabled: true,
  },
  {
    id: "le-devoir",
    name: "Le Devoir",
    url: "https://www.ledevoir.com/rss/manchettes.xml",
    category: "International",
    accessType: "europresse",
    enabled: true,
  },
  {
    id: "the-daily-telegraph",
    name: "The Daily Telegraph",
    url: googleNewsFeed("telegraph.co.uk", "en-GB", "GB", "12h"),
    category: "International",
    accessType: "europresse",
    enabled: true,
  },
];

/** Copie profonde des flux par défaut, modifiable sans effet de bord. */
export function getDefaultFeeds(): FeedSource[] {
  return DEFAULT_FEEDS.map((feed) => ({ ...feed }));
}
