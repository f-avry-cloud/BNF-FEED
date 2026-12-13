import type { AccessType } from "./types";
import { collapseWhitespace, decodeEntities, normalizeForSearch } from "./text";

/**
 * Résolution des actions de lecture via le portail de la BnF.
 *
 * Aucune requête n'est faite vers Europresse ni vers le proxy : l'application
 * se contente de construire les URLs officielles du proxy EZproxy de la BnF
 * (`bnf.idm.oclc.org`) et laisse le navigateur de l'utilisateur s'y rendre
 * avec sa propre session.
 */

/** Préfixe de connexion EZproxy de la BnF. */
export const DEFAULT_EZPROXY_PREFIX = "https://bnf.idm.oclc.org/login?url=";

/**
 * Europresse servi par le proxy de la BnF sous son propre nom d'hôte
 * (`nouveau-europresse-com.bnf.idm.oclc.org`). Sans session BnF active, le
 * proxy demande d'abord la connexion au compte lecteur, puis revient ici.
 */
export const DEFAULT_EUROPRESSE_URL = "https://nouveau-europresse-com.bnf.idm.oclc.org/Search/Reading";

/**
 * Entrée officielle de la BnF vers Europresse : après une déconnexion, elle
 * demande la connexion au compte lecteur puis rouvre la session Europresse.
 */
export const BNF_RECONNECT_URL =
  "https://bnf.idm.oclc.org/login?url=https://nouveau.europresse.com/access/ip/default.aspx?un=D000067U_1";

/**
 * Anciennes adresses par défaut, remplacées par `DEFAULT_EUROPRESSE_URL` dans
 * les configurations enregistrées : elles menaient à la page de connexion
 * d'Europresse au lieu de rattacher la session BnF.
 */
export const LEGACY_EUROPRESSE_URLS: readonly string[] = [
  "https://bnf.idm.oclc.org/login?url=https://nouveau.europresse.com/Search/ResultMobile",
];

/** Domaines dont les articles sont accessibles directement via EZproxy. */
export const EZPROXY_DIRECT_DOMAINS = ["mediapart.fr", "arretsurimages.net"] as const;

/**
 * Pages d'entrée « licence » : Mediapart ne reconnaît l'abonnement d'une
 * bibliothèque qu'après un passage, au travers du proxy, par cette page
 * (liens d'accès des bibliothèques : `login?url=https://www.mediapart.fr/licence`).
 * Ouvrir directement un article par le proxy ne suffit pas.
 */
export const LICENCE_ENTRY_URLS: Readonly<Record<string, string>> = {
  "mediapart.fr": "https://www.mediapart.fr/licence",
};

/**
 * Adresse de connexion EZproxy pour une page cible. Après `url=`, EZproxy
 * prend l'adresse telle quelle (tout ce qui suit, `&` compris) : encodée, elle
 * n'est pas reconnue et EZproxy affiche sa page « Database Menu ». Après
 * `qurl=`, il l'attend au contraire encodée. Le fragment (`#…`) n'est jamais
 * transmis.
 */
export function ezproxyLink(prefix: string, target: string): string {
  let address = target;
  try {
    const url = new URL(target);
    url.hash = "";
    address = url.href;
  } catch {
    // adresse laissée telle quelle
  }
  if (/[?&]qurl=$/i.test(prefix)) return prefix + encodeURIComponent(address);
  if (/[?&]url=$/i.test(prefix)) return prefix + address;
  return prefix + encodeURIComponent(address);
}

/** Page d'entrée « licence » du titre de cet article, ou `null`. */
export function licenceEntryFor(articleUrl: string): string | null {
  try {
    const host = new URL(articleUrl).hostname.toLowerCase();
    const domain = Object.keys(LICENCE_ENTRY_URLS).find((name) => host === name || host.endsWith(`.${name}`));
    return domain ? LICENCE_ENTRY_URLS[domain] : null;
  } catch {
    return null;
  }
}

export interface ResolverSettings {
  /** URL du portail Europresse (personnalisable dans les réglages). */
  europresseUrl: string;
  /** Préfixe EZproxy auquel est ajoutée l'adresse de l'article (voir `ezproxyLink`). */
  ezproxyPrefix: string;
}

export const DEFAULT_RESOLVER_SETTINGS: ResolverSettings = {
  europresseUrl: DEFAULT_EUROPRESSE_URL,
  ezproxyPrefix: DEFAULT_EZPROXY_PREFIX,
};

export type ArticleAction =
  | {
      mode: "direct";
      targetUrl: string;
      /**
       * Passage par la page « licence » du titre, puis article (repris par le
       * script compagnon grâce au fragment `#presse-bnf-a=`).
       */
      licenceUrl?: string;
    }
  | { mode: "europresse"; targetUrl: string; searchQuery: string; source: string };

/**
 * Paramètres du fragment (`#…`) ajouté à l'adresse Europresse pour le script
 * compagnon : titre à rechercher et nom du journal. Un fragment n'est jamais
 * envoyé aux serveurs ; sans script compagnon, il est simplement ignoré.
 */
export const HANDOFF_QUERY_PARAM = "presse-bnf-q";
export const HANDOFF_SOURCE_PARAM = "presse-bnf-s";
export const HANDOFF_URL_PARAM = "presse-bnf-u";
export const HANDOFF_DATE_PARAM = "presse-bnf-d";
/** Article à ouvrir après la page « licence » (accès direct). */
export const HANDOFF_ARTICLE_PARAM = "presse-bnf-a";

export interface SearchHandoff {
  searchQuery: string;
  source: string;
  /** Adresse de l'article : ses mots servent de seconde recherche. */
  articleUrl?: string;
  /** Date de publication (ISO) : indique si l'article est peut-être trop récent. */
  publishedAt?: string | null;
}

/** Ajoute à l'adresse Europresse, dans le fragment, l'article à rechercher. */
export function withSearchHandoff(portalUrl: string, handoff: SearchHandoff): string {
  try {
    const url = new URL(portalUrl);
    const params = new URLSearchParams();
    params.set(HANDOFF_QUERY_PARAM, handoff.searchQuery);
    if (handoff.source) params.set(HANDOFF_SOURCE_PARAM, handoff.source);
    if (handoff.articleUrl) params.set(HANDOFF_URL_PARAM, handoff.articleUrl);
    if (handoff.publishedAt) params.set(HANDOFF_DATE_PARAM, handoff.publishedAt);
    url.hash = params.toString();
    return url.toString();
  } catch {
    return portalUrl;
  }
}

/** Hôtes d'agrégateurs dont les liens d'articles ne disent rien du titre. */
const AGGREGATOR_HOSTS = ["news.google.com"];

/** Le lien mène-t-il à un agrégateur plutôt qu'au site du journal ? */
export function isAggregatorLink(url: string): boolean {
  try {
    return AGGREGATOR_HOSTS.includes(new URL(url).hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Libellé de l'origine d'un flux : son site, ou « lesoir.be · via Google »
 * pour un flux Google Actualités limité à un site.
 */
export function feedOriginLabel(feedUrl: string): string {
  try {
    const url = new URL(feedUrl);
    const host = url.hostname.replace(/^www\./, "");
    if (!isAggregatorLink(feedUrl)) return host;
    const site = url.searchParams.get("q")?.match(/(?:^|\s)site:(\S+)/)?.[1];
    return site ? `${site} · via Google` : "Google Actualités";
  } catch {
    return feedUrl;
  }
}

export interface ResolvableArticle {
  title: string;
  link: string;
  accessType?: AccessType;
  /** Nom du journal, utilisé pour retirer un éventuel suffixe du titre. */
  source?: string;
  /** Date de publication (ISO), transmise au script compagnon. */
  publishedAt?: string | null;
}

/* -------------------------------------------------------------------------- */
/*                           Nettoyage des titres                             */
/* -------------------------------------------------------------------------- */

/** Noms de médias fréquemment accolés en fin de titre dans les flux RSS. */
const KNOWN_SOURCES = [
  "Le Monde",
  "Le Monde.fr",
  "Le Monde diplomatique",
  "Les Échos",
  "Les Echos Start",
  "Les Echos Week-End",
  "Le Figaro",
  "Le Figaro Étudiant",
  "Le Figaro Vox",
  "Madame Figaro",
  "Libération",
  "Courrier international",
  "Mediapart",
  "Le Club de Mediapart",
  "Arrêt sur images",
  "Ouest-France",
  "Le Télégramme",
  "Le Parisien",
  "Aujourd'hui en France",
  "L'Obs",
  "L'Express",
  "Le Point",
  "La Croix",
  "L'Opinion",
  "L'Équipe",
  "L'Humanité",
  "Franceinfo",
  "France Info",
  "France 24",
  "France Inter",
  "RFI",
  "20 Minutes",
  "Marianne",
  "Challenges",
  "La Tribune",
  "Le JDD",
  "Sud Ouest",
  "La Dépêche",
  "La Voix du Nord",
  "Le Progrès",
  "Le Dauphiné libéré",
  "Nice-Matin",
  "Le Temps",
  "Le Soir",
  "Le Devoir",
  "The Telegraph",
  "The Daily Telegraph",
  "The Sunday Telegraph",
  "El Watan",
  "AFP",
];

function normalizeSourceName(name: string): string {
  return normalizeForSearch(name)
    .replace(/^www\./, "")
    .replace(/\.(fr|com|net|org|info)$/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const KNOWN_SOURCE_KEYS = new Set(KNOWN_SOURCES.map(normalizeSourceName));

/** Rubriques éditoriales placées en tête de titre (« VIDÉO. », « INFO LE FIGARO - »…). */
const LEADING_LABEL =
  /^(?:EN DIRECT|DIRECT|LIVE|VIDÉOS?|VIDEOS?|PHOTOS?|INFOS?(?: [A-ZÀ-ÖØ-Ý'’-]+(?: [A-ZÀ-ÖØ-Ý'’-]+){0,3})?|EXCLUSIF|ENQUÊTE|ENQUETE|GRAND ENTRETIEN|ENTRETIEN|INTERVIEW|TRIBUNE|ÉDITORIAL|EDITORIAL|ÉDITO|EDITO|ANALYSE|RÉCIT|RECIT|REPORTAGE|PORTRAIT|CHRONIQUE|DÉCRYPTAGE|DECRYPTAGE|TÉMOIGNAGES?|TEMOIGNAGES?|PODCAST|CARTES?|INFOGRAPHIE|ABONNÉS?|ABONNES?|AVIS|CRITIQUE|OPINION|POINT DE VUE|FACT-CHECK|VRAI OU FAUX|QUIZ|EXPLICATIONS?|BILLET|ALERTE|URGENT)\s*(?:[.:|,]|\s[-–—])\s*/;

/** Préfixe entre crochets : « [VIDÉO] », « [Abonnés] »… */
const LEADING_BRACKET = /^\[[^\]]{1,40}\]\s*/;

/** Séparateur suivi du dernier segment du titre. */
const TRAILING_SEGMENT = /\s+[-|–—•:]\s+((?:(?!\s[-|–—•:]\s).){1,60})$|\s*\|\s*([^|]{1,60})$/;

/** Suffixe de type nom de domaine : « - lemonde.fr ». */
const TRAILING_DOMAIN = /\s+[-|–—•]\s+(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:fr|com|net|org|info|eu)\/?$/i;

/** Mention de source entre parenthèses en fin de titre : « (AFP) ». */
const TRAILING_PAREN = /\s*\(([^()]{1,40})\)$/;

function isSourceName(segment: string, extraSource?: string): boolean {
  const key = normalizeSourceName(segment);
  if (!key) return false;
  if (KNOWN_SOURCE_KEYS.has(key)) return true;
  return Boolean(extraSource && key === normalizeSourceName(extraSource));
}

/**
 * Nettoie un titre d'article pour maximiser les résultats dans Europresse :
 * - supprime les suffixes de média (` - Le Monde`, ` | Les Échos`…) ;
 * - supprime les rubriques en tête (`VIDÉO.`, `INFO LE FIGARO -`, `[Abonnés]`…) ;
 * - supprime les guillemets (typographiques et droits), qui déclencheraient
 *   une recherche d'expression exacte ;
 * - normalise apostrophes, espaces insécables et espaces superflus.
 *
 * @param title  Titre brut issu du flux RSS.
 * @param source Nom du journal (facultatif), retiré lui aussi s'il suffixe le titre.
 */
export function cleanArticleTitle(title: string, source?: string): string {
  const original = collapseWhitespace(decodeEntities(title ?? ""));
  let text = original
    .replace(/[«»“”„‟‹›"]/g, " ")
    .replace(/[‘’‚‛`´]/g, "'")
    .replace(/…$|\.{3}$/, "");
  text = collapseWhitespace(text);

  // Suffixes : on répète pour traiter « … - Vidéo - Le Monde.fr » par exemple.
  for (let pass = 0; pass < 3; pass++) {
    const before = text;
    text = text.replace(TRAILING_DOMAIN, "");
    const paren = text.match(TRAILING_PAREN);
    if (paren && isSourceName(paren[1], source)) {
      text = text.slice(0, paren.index);
    }
    const segment = text.match(TRAILING_SEGMENT);
    const segmentText = segment ? (segment[1] ?? segment[2] ?? "") : "";
    if (segment && isSourceName(segmentText, source)) {
      text = text.slice(0, segment.index);
    }
    text = text.trim();
    if (text === before) break;
  }

  // Rubriques en tête de titre.
  for (let pass = 0; pass < 3; pass++) {
    const before = text;
    text = text.replace(LEADING_BRACKET, "").replace(LEADING_LABEL, "").trim();
    if (text === before) break;
  }

  text = collapseWhitespace(text.replace(/^[\s\-–—|:.,]+|[\s\-–—|:,]+$/g, ""));
  return text || original;
}

/* -------------------------------------------------------------------------- */
/*                         Résolution de l'action                             */
/* -------------------------------------------------------------------------- */

/** Indique si l'URL appartient à un domaine accessible directement via EZproxy. */
export function isEzproxyDirectDomain(link: string): boolean {
  try {
    const host = new URL(link).hostname.toLowerCase();
    return EZPROXY_DIRECT_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

/** Vérifie qu'une URL de portail saisie par l'utilisateur est exploitable. */
export function isValidPortalUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Détermine comment ouvrir un article via la BnF.
 *
 * - `direct` : l'article est ouvert au travers d'EZproxy
 *   (`https://bnf.idm.oclc.org/login?url=<adresse de l'article>`).
 * - `europresse` : le portail Europresse est ouvert et le titre nettoyé est
 *   fourni pour être collé dans le moteur de recherche.
 */
export function resolveArticleAction(
  article: ResolvableArticle,
  settings: Partial<ResolverSettings> = {},
): ArticleAction {
  const ezproxyPrefix =
    settings.ezproxyPrefix && isValidPortalUrl(settings.ezproxyPrefix)
      ? settings.ezproxyPrefix
      : DEFAULT_EZPROXY_PREFIX;
  const europresseUrl =
    settings.europresseUrl &&
    isValidPortalUrl(settings.europresseUrl) &&
    !LEGACY_EUROPRESSE_URLS.includes(settings.europresseUrl)
      ? settings.europresseUrl
      : DEFAULT_EUROPRESSE_URL;

  if (article.accessType === "ezproxy_direct" || isEzproxyDirectDomain(article.link)) {
    const licence = licenceEntryFor(article.link);
    return {
      mode: "direct",
      targetUrl: ezproxyLink(ezproxyPrefix, article.link),
      ...(licence && {
        licenceUrl: `${ezproxyLink(ezproxyPrefix, licence)}#${new URLSearchParams({
          [HANDOFF_ARTICLE_PARAM]: article.link,
        }).toString()}`,
      }),
    };
  }

  const searchQuery = cleanArticleTitle(article.title, article.source);
  const source = article.source ?? "";
  return {
    mode: "europresse",
    targetUrl: withSearchHandoff(europresseUrl, {
      searchQuery,
      source,
      // Un lien d'agrégateur (Google Actualités) ne contient pas les mots du titre.
      articleUrl: isAggregatorLink(article.link) ? undefined : article.link,
      publishedAt: article.publishedAt,
    }),
    searchQuery,
    source,
  };
}
