/**
 * Utilitaires de manipulation de texte, sans dépendance, utilisables côté
 * serveur comme côté client.
 */

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  ensp: " ",
  emsp: " ",
  thinsp: "\u2009",
  shy: "",
  laquo: "«",
  raquo: "»",
  lsquo: "‘",
  rsquo: "’",
  sbquo: "‚",
  ldquo: "“",
  rdquo: "”",
  bdquo: "„",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  middot: "·",
  bull: "•",
  deg: "°",
  euro: "€",
  copy: "©",
  reg: "®",
  trade: "™",
  times: "×",
  agrave: "à",
  aacute: "á",
  acirc: "â",
  auml: "ä",
  aelig: "æ",
  ccedil: "ç",
  egrave: "è",
  eacute: "é",
  ecirc: "ê",
  euml: "ë",
  icirc: "î",
  iuml: "ï",
  ocirc: "ô",
  ouml: "ö",
  oelig: "œ",
  ugrave: "ù",
  ucirc: "û",
  uuml: "ü",
  yuml: "ÿ",
  Agrave: "À",
  Acirc: "Â",
  AElig: "Æ",
  Ccedil: "Ç",
  Egrave: "È",
  Eacute: "É",
  Ecirc: "Ê",
  Euml: "Ë",
  Icirc: "Î",
  Iuml: "Ï",
  Ocirc: "Ô",
  OElig: "Œ",
  Ugrave: "Ù",
  Ucirc: "Û",
  Uuml: "Ü",
};

/** Décode les entités HTML nommées courantes et numériques. */
export function decodeEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] === "#") {
      const codePoint =
        entity[1] === "x" || entity[1] === "X"
          ? Number.parseInt(entity.slice(2), 16)
          : Number.parseInt(entity.slice(1), 10);
      if (Number.isFinite(codePoint) && codePoint > 0 && codePoint <= 0x10ffff) {
        try {
          return String.fromCodePoint(codePoint);
        } catch {
          return match;
        }
      }
      return match;
    }
    return NAMED_ENTITIES[entity] ?? NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

/** Remplace toutes les suites d'espaces (y compris insécables) par un espace. */
export function collapseWhitespace(input: string): string {
  return input.replace(/[\s\u00a0\u2009\u202f\u200b]+/g, " ").trim();
}

function removeTags(input: string): string {
  return input
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|iframe)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/?(br|p|div|li|ul|ol|h[1-6]|blockquote|figure|figcaption|tr|td)\b[^>]*>/gi, " ")
    .replace(/<\/?[a-z!][^>]*>/gi, "");
}

/**
 * Convertit un fragment HTML en texte brut : supprime les balises (y compris
 * lorsqu'elles sont échappées en entités), décode les entités et normalise
 * les espaces.
 */
export function stripHtml(html: string | null | undefined): string {
  if (!html) return "";
  // Deux passes : certaines descriptions contiennent du HTML échappé
  // (`&lt;p&gt;…`) qui ne devient balise qu'après décodage.
  const firstPass = decodeEntities(removeTags(html));
  return collapseWhitespace(decodeEntities(removeTags(firstPass)));
}

/** Tronque un texte au dernier mot entier avant `maxLength`. */
export function truncate(input: string, maxLength: number): string {
  if (input.length <= maxLength) return input;
  const slice = input.slice(0, maxLength);
  const lastSpace = slice.lastIndexOf(" ");
  const cut = lastSpace > maxLength * 0.6 ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[\s,;:.–—-]+$/, "")}…`;
}

/** Minuscules sans accents, pour la recherche et les comparaisons. */
export function normalizeForSearch(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * Hachage non cryptographique 53 bits (cyrb53), encodé en base 36.
 * Sert à dériver des identifiants courts et stables à partir d'URLs.
 */
export function hashString(input: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** Transforme un nom en identifiant lisible (`Le Télégramme` → `le-telegramme`). */
export function slugify(input: string): string {
  return (
    normalizeForSearch(input)
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "flux"
  );
}
