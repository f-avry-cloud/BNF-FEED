// ==UserScript==
// @name         Presse BnF : ouverture automatique dans Europresse
// @namespace    https://presse-bnf.vercel.app/
// @version      1.7.1
// @description  Depuis Presse BnF, lance la recherche du titre dans Europresse (via le proxy de la BnF), ouvre l'article dès qu'il est identifié et l'affiche dans un mode lecture adapté au téléphone.
// @author       Presse BnF
// @match        https://presse-bnf.vercel.app/*
// @match        https://nouveau-europresse-com.bnf.idm.oclc.org/*
// @match        https://nouveau.europresse.com/*
// @match        https://bnf.idm.oclc.org/*
// @match        https://www-mediapart-fr.bnf.idm.oclc.org/*
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @run-at       document-end
// @noframes
// @downloadURL  https://presse-bnf.vercel.app/presse-bnf-europresse.user.js
// @updateURL    https://presse-bnf.vercel.app/presse-bnf-europresse.user.js
// ==/UserScript==

/*
 * Fonctionnement
 *
 * 1. Dans Presse BnF, le bouton « Ouvrir dans Europresse » ouvre Europresse
 *    (au travers du proxy de la BnF) avec, dans le fragment de l'adresse
 *    (#presse-bnf-q=…), le titre, le journal, l'adresse et la date de
 *    l'article. Un fragment n'est jamais transmis aux serveurs. Le script
 *    note aussi la demande dans son propre stockage, pour le cas où une page
 *    de connexion BnF ferait perdre le fragment.
 * 2. Sur Europresse, le script lance des recherches de plus en plus larges,
 *    limitées à la période de parution de l'article (3 jours pour un article
 *    du jour, 1 an si sa date est inconnue), jusqu'à obtenir un résultat :
 *      a. tous les mots du titre, dans les titres (TIT_HEAD=) ;
 *      b. les mots de l'adresse de l'article, dans les titres (méthode
 *         d'Ophirofox : le titre d'origine y figure souvent) ;
 *      c. les 4 mots les plus distinctifs du titre, dans les titres (le
 *         moteur d'Europresse exige chacun des mots demandés) ;
 *      d. les mots principaux du titre, dans le texte (TEXT=).
 * 3. Sur les résultats :
 *      - un seul résultat : il s'ouvre ;
 *      - un seul article du journal d'origine : il s'ouvre ;
 *      - plusieurs articles de ce journal : le premier s'ouvre s'ils portent
 *        le même titre, ou celui dont le titre est nettement le plus proche ;
 *        sinon la liste est filtrée sur ce journal ;
 *      - aucun article de ce journal : la liste reste affichée.
 *    Un résultat isolé ne s'ouvre que s'il vient du bon journal, d'une
 *    recherche par le titre complet ou l'adresse, ou si son titre est
 *    proche. Les résultats datés bien avant l'article sont écartés.
 *    Un bandeau explique ce qui a été cherché quand rien n'est trouvé.
 * 4. Sur la page d'un article, un mode lecture remplace la mise en page
 *    d'Europresse : texte lisible sur téléphone, taille réglable, thème
 *    clair, sépia ou sombre, progression de lecture. « Version d'origine »
 *    revient à la page d'Europresse (choix mémorisé).
 *
 * Tout se passe dans votre navigateur, avec votre propre session BnF.
 * Aucune donnée n'est envoyée ailleurs. Les repères de la page Europresse
 * (Keywords, NativeQuery, btnSearch, DateFilter_DateRange,
 * resultOperations-count, docList-links) sont ceux de l'extension libre
 * Ophirofox.
 */

(function () {
  "use strict";

  var VERSION = "1.7.1";
  var MARK_ATTRIBUTE = "data-presse-bnf-compagnon";
  var STORAGE_KEY = "presse-bnf:pending";
  var PENDING_TTL_MS = 10 * 60 * 1000;
  var WAIT_TIMEOUT_MS = 12000;
  var PARAMS = {
    query: "presse-bnf-q",
    source: "presse-bnf-s",
    url: "presse-bnf-u",
    published: "presse-bnf-d",
    article: "presse-bnf-a",
  };
  // Entrée officielle de la BnF vers Europresse (ouvre la session Europresse).
  var AUTH_URL =
    "https://bnf.idm.oclc.org/login?url=https://nouveau.europresse.com/access/ip/default.aspx?un=D000067U_1";
  // Fil d'articles de l'application.
  var APP_URL = "https://presse-bnf.vercel.app/";
  // Mediapart : l'abonnement de la BnF n'est reconnu qu'après un passage par
  // cette page d'entrée, au travers du proxy ; l'article est ouvert ensuite.
  var MEDIAPART_LICENCE_URL = "https://www.mediapart.fr/licence";
  var MEDIAPART_KEY = "presse-bnf:mediapart";
  var EZPROXY_LOGIN = "https://bnf.idm.oclc.org/login?url=";
  var SEARCH_PAGES = [
    "/search/reading",
    "/search/simple",
    "/search/advanced",
    "/search/advancedmobile",
    "/search/express",
  ];
  var STOPWORDS = { d: 1, l: 1, et: 1, ou: 1, sauf: 1, sans: 1, or: 1, par: 1 };
  // Valeurs de DateFilter_DateRange (repères d'Ophirofox).
  var RANGES = { threeDays: "11", week: "3", month: "4", threeMonths: "5", sixMonths: "6", year: "7", twoYears: "8" };
  var DAY_MS = 24 * 3600 * 1000;

  /* ------------------------------- Stockage ------------------------------- */

  function hasGM(name) {
    return typeof GM !== "undefined" && GM && typeof GM[name] === "function";
  }

  function gmGet(key) {
    try {
      if (hasGM("getValue")) return Promise.resolve(GM.getValue(key, null));
      if (typeof GM_getValue === "function") return Promise.resolve(GM_getValue(key, null));
    } catch (error) {
      /* stockage indisponible */
    }
    return Promise.resolve(null);
  }

  function gmSet(key, value) {
    try {
      if (hasGM("setValue")) return Promise.resolve(GM.setValue(key, value));
      if (typeof GM_setValue === "function") return Promise.resolve(GM_setValue(key, value));
    } catch (error) {
      /* stockage indisponible */
    }
    return Promise.resolve();
  }

  function gmDelete(key) {
    try {
      if (hasGM("deleteValue")) return Promise.resolve(GM.deleteValue(key));
      if (typeof GM_deleteValue === "function") return Promise.resolve(GM_deleteValue(key));
    } catch (error) {
      /* stockage indisponible */
    }
    return Promise.resolve();
  }

  function storageGet() {
    return gmGet(STORAGE_KEY);
  }

  function storageSet(value) {
    return gmSet(STORAGE_KEY, value);
  }

  function storageDelete() {
    try {
      if (hasGM("deleteValue")) return Promise.resolve(GM.deleteValue(STORAGE_KEY));
      if (typeof GM_deleteValue === "function") return Promise.resolve(GM_deleteValue(STORAGE_KEY));
    } catch (error) {
      /* stockage indisponible */
    }
    return Promise.resolve();
  }

  function loadPending() {
    return storageGet().then(function (raw) {
      if (!raw) return null;
      try {
        var pending = typeof raw === "string" ? JSON.parse(raw) : raw;
        if (!pending || typeof pending.query !== "string" || !pending.query) return null;
        if (Date.now() - Number(pending.at || 0) > PENDING_TTL_MS) return null;
        if (!Array.isArray(pending.queries)) pending.queries = buildQueries(pending);
        return pending;
      } catch (error) {
        return null;
      }
    });
  }

  function savePending(pending) {
    return storageSet(JSON.stringify(pending));
  }

  function newPending(fields) {
    var pending = {
      query: fields.query,
      source: fields.source || "",
      url: fields.url || "",
      published: fields.published || "",
      at: Date.now(),
      stage: "search",
      attempt: 0,
      authTried: false,
    };
    pending.queries = buildQueries(pending);
    return pending;
  }

  /* --------------------------- Requêtes Europresse ------------------------- */

  function normalize(text) {
    return String(text || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/œ/g, "oe")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  /** Mots du titre (sans ponctuation, ni mots vides, ni opérateurs Europresse). */
  function titleWords(title) {
    return String(title || "")
      .replace(/œ/g, "oe")
      .replace(/Œ/g, "Oe")
      .split(/[^\p{L}\p{M}\p{Nd}]+/u)
      .filter(function (word) {
        return word && !STOPWORDS[word.toLowerCase()];
      });
  }

  /** Mots de l'adresse de l'article (méthode d'Ophirofox), ou "" s'il y en a moins de 3. */
  function slugKeywords(url) {
    var slug = String(url || "").split(/[?#]/)[0].split("/").filter(Boolean).pop() || "";
    var words = slug
      .replace(/\.html?$/, "")
      .split(/[-_]/)
      .filter(function (word) {
        return word.length > 3 && !/\d/.test(word);
      })
      .slice(0, 5)
      .map(function (word) {
        // « lhopital » peut venir de « l'hôpital » : on cherche les deux formes.
        return /^[ld][aeiouy]/.test(word) ? "(" + word + " OU " + word.slice(1) + ")" : word;
      });
    return words.length >= 3 ? words.join(" ") : "";
  }

  // Mots courants, sans intérêt pour une recherche dans le texte.
  var COMMON_WORDS = {};
  ("dans pour avec sous chez vers entre contre selon apres avant depuis pendant comme mais donc " +
    "leur leurs cette ceux celle celles elle elles nous vous plus moins tres tout tous toute toutes " +
    "etre avoir fait sont etait encore aussi")
    .split(" ")
    .forEach(function (word) {
      COMMON_WORDS[word] = 1;
    });

  /**
   * Les mots les plus distinctifs du titre (au plus `limit`), dans leur ordre :
   * noms propres d'abord (« Belém », « BCE »), puis les mots les plus longs.
   * Avec `withoutKicker`, la rubrique placée avant les deux-points
   * (« Climat : … ») est écartée, car elle manque souvent au titre imprimé.
   */
  function distinctiveWords(title, limit, withoutKicker) {
    var text = String(title || "");
    if (withoutKicker) {
      var parts = /^([^:]{1,40}?)\s*:\s+(.+)$/.exec(text);
      if (parts && significant(titleWords(parts[2])).length >= 3) text = parts[2];
    }
    var words = titleWords(text);
    var candidates = words
      .map(function (word, index) {
        return { word: word, index: index, proper: index > 0 && /^\p{Lu}/u.test(word) && word.length >= 2 };
      })
      .filter(function (entry) {
        return entry.proper || isSignificant(entry.word);
      });
    if (candidates.length < 2) return words.join(" ");
    return candidates
      .sort(function (a, b) {
        return Number(b.proper) - Number(a.proper) || b.word.length - a.word.length || a.index - b.index;
      })
      .slice(0, limit)
      .sort(function (a, b) {
        return a.index - b.index;
      })
      .map(function (entry) {
        return entry.word;
      })
      .join(" ");
  }

  function isSignificant(word) {
    return word.length >= 4 && !COMMON_WORDS[normalize(word)];
  }

  function significant(words) {
    return words.filter(isSignificant);
  }

  function buildQueries(pending) {
    var queries = [];
    var add = function (query) {
      if (query && queries.indexOf(query) === -1) queries.push(query);
    };
    var title = titleWords(pending.query).join(" ");
    if (title) add("TIT_HEAD=" + title);
    var slug = slugKeywords(pending.url);
    if (slug) add("TIT_HEAD=" + slug);
    // Le moteur d'Europresse exige tous les mots demandés : on réduit aux plus distinctifs.
    var distinctive = distinctiveWords(pending.query, 4, true);
    if (distinctive) add("TIT_HEAD=" + distinctive);
    var main = distinctiveWords(pending.query, 6, false);
    if (main) add("TEXT=" + main);
    return queries;
  }

  /* -------------------------------- Outils -------------------------------- */

  /** Attend qu'un élément soit présent (pages construites en JavaScript). */
  function waitFor(find, timeout) {
    return new Promise(function (resolve) {
      var found = find();
      if (found) {
        resolve(found);
        return;
      }
      var done = false;
      var observer = new MutationObserver(function () {
        var element = find();
        if (element && !done) {
          done = true;
          observer.disconnect();
          resolve(element);
        }
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
      setTimeout(function () {
        if (done) return;
        done = true;
        observer.disconnect();
        resolve(find() || null);
      }, timeout || WAIT_TIMEOUT_MS);
    });
  }

  /** Texte d'un élément, morceaux séparés par des espaces (« titre » + « journal »). */
  function textOf(element) {
    var parts = [];
    var walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) parts.push(walker.currentNode.nodeValue);
    return parts.join(" ");
  }

  /** Période de recherche couvrant la parution de l'article, avec une marge. */
  function dateRangeFor(published) {
    var time = Date.parse(published || "");
    if (isNaN(time)) return RANGES.year;
    var days = (Date.now() - time) / DAY_MS;
    if (days <= 1.5) return RANGES.threeDays;
    if (days <= 4) return RANGES.week;
    if (days <= 20) return RANGES.month;
    if (days <= 75) return RANGES.threeMonths;
    if (days <= 160) return RANGES.sixMonths;
    if (days <= 330) return RANGES.year;
    return RANGES.twoYears;
  }

  var MONTHS = {
    janvier: 0, fevrier: 1, mars: 2, avril: 3, mai: 4, juin: 5,
    juillet: 6, aout: 7, septembre: 8, octobre: 9, novembre: 10, decembre: 11,
  };
  var DATE_PATTERN = /\b(\d{1,2})(?:er)? (janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre) (\d{4})\b/;

  /** Date affichée d'un résultat (« vendredi 12 décembre 2026 »), ou null. */
  function resultDate(entry) {
    var holder = entry.item.querySelector("time, [class*='date'], [class*='Date']");
    var texts = holder ? [textOf(holder), textOf(entry.item)] : [textOf(entry.item)];
    for (var i = 0; i < texts.length; i++) {
      var match = DATE_PATTERN.exec(normalize(texts[i]));
      if (match) return new Date(Number(match[3]), MONTHS[match[2]], Number(match[1])).getTime();
    }
    return null;
  }

  /** Le résultat est-il de la même période que l'article ? (inconnu : oui) */
  function plausibleDate(entry, published) {
    var time = Date.parse(published || "");
    var date = resultDate(entry);
    if (isNaN(time) || date === null) return true;
    return date >= time - 3 * DAY_MS && date <= time + 3 * DAY_MS;
  }

  function hoursSince(iso) {
    var time = Date.parse(iso || "");
    return isNaN(time) ? null : (Date.now() - time) / 3600000;
  }

  /**
   * Garde un élément fixe lisible et visible quel que soit le zoom : sur une
   * page conçue pour ordinateur, Safari sur téléphone l'affiche dézoomée, et
   * un élément fixe peut sortir de l'écran quand on zoome. L'élément suit la
   * partie visible de la page (« top » : bandeau en haut, sinon bouton en bas
   * à droite) et garde la même taille à l'écran.
   */
  function fitToScreen(node, anchor) {
    var viewport = window.visualViewport;
    if (!viewport) return;
    function fit() {
      var scale = viewport.scale > 0 ? viewport.scale : 1;
      var factor = Math.min(4, Math.max(0.25, 1 / scale));
      node.style.right = "auto";
      node.style.bottom = "auto";
      if (anchor === "bottom-left" || anchor === "sheet") {
        // Coin bas-gauche de l'élément placé en bas à gauche de la partie visible.
        node.style.transformOrigin = "0 100%";
        node.style.transform = "translate(0, -100%) scale(" + factor.toFixed(4) + ")";
        node.style.left = viewport.offsetLeft + (anchor === "sheet" ? 8 : 16) * factor + "px";
        node.style.top = viewport.offsetTop + viewport.height - (anchor === "sheet" ? 8 : 24) * factor + "px";
        if (anchor === "sheet") {
          node.style.width = Math.max(200, viewport.width * scale - 16) + "px";
          node.style.boxSizing = "border-box";
          node.style.maxHeight = viewport.height * scale * 0.8 + "px";
        }
      } else if (anchor === "top") {
        node.style.transformOrigin = "0 0";
        node.style.transform = "scale(" + factor.toFixed(4) + ")";
        node.style.left = viewport.offsetLeft + 8 * factor + "px";
        node.style.top = viewport.offsetTop + 8 * factor + "px";
        node.style.width = Math.max(200, viewport.width * scale - 16) + "px";
        node.style.boxSizing = "border-box";
        node.style.maxHeight = viewport.height * scale * 0.6 + "px";
      } else {
        // Coin bas-droit de l'élément placé au coin bas-droit de la partie visible.
        node.style.transformOrigin = "100% 100%";
        node.style.transform = "translate(-100%, -100%) scale(" + factor.toFixed(4) + ")";
        node.style.left = viewport.offsetLeft + viewport.width - 16 * factor + "px";
        node.style.top = viewport.offsetTop + viewport.height - 24 * factor + "px";
      }
    }
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
  }

  /** Bandeau d'information de Presse BnF, en haut de la page Europresse. */
  function showBanner(title, lines, action) {
    var old = document.getElementById("presse-bnf-banner");
    if (old) old.remove();
    var banner = document.createElement("div");
    banner.id = "presse-bnf-banner";
    banner.setAttribute("role", "status");
    banner.style.cssText =
      "position:fixed;left:8px;right:8px;top:8px;z-index:2147483647;background:#121212;color:#faf9f6;" +
      "font:14px/1.45 -apple-system,system-ui,sans-serif;padding:12px 40px 12px 14px;border-radius:10px;" +
      "box-shadow:0 6px 24px rgba(0,0,0,.35);max-height:60vh;overflow:auto";
    var heading = document.createElement("strong");
    heading.textContent = "Presse BnF : " + title;
    banner.appendChild(heading);
    lines.forEach(function (line) {
      var p = document.createElement("div");
      p.style.cssText = "margin-top:6px;opacity:.9" + (line.mono ? ";font:12px/1.4 ui-monospace,Menlo,monospace" : "");
      p.textContent = line.text;
      banner.appendChild(p);
    });
    if (action) {
      var button = document.createElement("button");
      button.type = "button";
      button.textContent = action.label;
      button.style.cssText =
        "margin-top:8px;background:#faf9f6;color:#121212;border:0;border-radius:6px;padding:6px 10px;font:inherit;cursor:pointer";
      button.addEventListener("click", function () {
        action.run();
        banner.remove();
      });
      banner.appendChild(button);
    }
    var close = document.createElement("button");
    close.type = "button";
    close.textContent = "×";
    close.setAttribute("aria-label", "Fermer");
    close.style.cssText =
      "position:absolute;top:6px;right:8px;background:none;border:0;color:inherit;font-size:22px;line-height:1;padding:4px;cursor:pointer";
    close.addEventListener("click", function () {
      banner.remove();
    });
    banner.appendChild(close);
    (document.body || document.documentElement).appendChild(banner);
    fitToScreen(banner, "top");
  }

  function triedLines(pending) {
    return pending.queries.slice(0, pending.attempt + 1).map(function (query) {
      return { text: query, mono: true };
    });
  }

  /* ------------------------------ Presse BnF ------------------------------ */

  function onApp() {
    // Signale à l'application que le script est installé. Au démarrage, React
    // peut réinitialiser les attributs de <html> : la marque est alors reposée.
    var root = document.documentElement;
    var mark = function () {
      if (root.getAttribute(MARK_ATTRIBUTE) !== VERSION) root.setAttribute(MARK_ATTRIBUTE, VERSION);
    };
    mark();
    new MutationObserver(mark).observe(root, { attributes: true, attributeFilter: [MARK_ATTRIBUTE] });
    window.addEventListener("load", mark);

    document.addEventListener(
      "click",
      function (event) {
        var target = event.target;
        var direct = target && target.closest ? target.closest("a[data-presse-bnf-article]") : null;
        if (direct) {
          // Mediapart : l'article à ouvrir après la page d'entrée de la BnF.
          gmSet(MEDIAPART_KEY, JSON.stringify({ url: direct.getAttribute("data-presse-bnf-article"), at: Date.now() }));
          return;
        }
        var link = target && target.closest ? target.closest("a[data-europresse-query]") : null;
        if (!link) return;
        var query = link.getAttribute("data-europresse-query");
        if (!query) return;
        savePending(
          newPending({
            query: query,
            source: link.getAttribute("data-europresse-source"),
            url: link.getAttribute("data-europresse-url"),
            published: link.getAttribute("data-europresse-date"),
          }),
        );
      },
      true,
    );
  }

  /* ------------------------------ Europresse ------------------------------ */

  /** Lit la demande transmise dans le fragment de l'adresse, puis efface le fragment. */
  function readHandoff() {
    var hash = location.hash ? location.hash.slice(1) : "";
    if (hash.indexOf(PARAMS.query + "=") === -1) return null;
    var params = new URLSearchParams(hash);
    try {
      history.replaceState(history.state, "", location.pathname + location.search);
    } catch (error) {
      /* sans importance */
    }
    var query = params.get(PARAMS.query);
    if (!query) return null;
    return newPending({
      query: query,
      source: params.get(PARAMS.source),
      url: params.get(PARAMS.url),
      published: params.get(PARAMS.published),
    });
  }

  function hideHighlights() {
    var style = document.createElement("style");
    style.textContent = "mark{background:none!important;color:inherit!important;font-weight:inherit!important}";
    (document.head || document.documentElement).appendChild(style);
  }

  /** Remplit le champ de recherche de la page et lance la recherche. */
  function submitQuery(query, range) {
    var fields = ["Keywords", "NativeQuery"]
      .map(function (id) {
        return document.getElementById(id);
      })
      .filter(Boolean);
    if (!fields.length) return false;
    fields.forEach(function (field) {
      field.value = query;
    });
    var select = document.getElementById("DateFilter_DateRange");
    if (select && select.querySelector('option[value="' + range + '"]')) select.value = range;
    var form = fields[0].form;
    if (form) {
      form.submit();
      return true;
    }
    var button = document.getElementById("btnSearch");
    if (button) {
      button.click();
      return true;
    }
    return false;
  }

  function runSearch(pending) {
    return waitFor(function () {
      return document.getElementById("Keywords") || document.getElementById("NativeQuery");
    }).then(function (field) {
      var query = pending.queries[pending.attempt];
      if (!field || !query) {
        showBanner("recherche impossible sur cette page", [
          { text: "Le champ de recherche d'Europresse n'a pas été trouvé (" + location.pathname + ")." },
          { text: "Le titre est dans le presse-papiers : collez-le dans la recherche." },
        ]);
        return storageDelete();
      }
      pending.stage = "results";
      return savePending(pending).then(function () {
        if (!submitQuery(query, dateRangeFor(pending.published))) return storageDelete();
      });
    });
  }

  /** Conteneur d'un résultat : le plus grand ancêtre qui ne mène qu'à ce document. */
  function resultItem(link) {
    var href = link.getAttribute("href");
    var element = link;
    while (element.parentElement) {
      var others = Array.prototype.some.call(element.parentElement.querySelectorAll("a.docList-links"), function (other) {
        return other.getAttribute("href") !== href;
      });
      if (others) break;
      element = element.parentElement;
    }
    return element;
  }

  /** Un résultat par document : { link, item }. */
  function resultEntries(links) {
    var seen = [];
    var entries = [];
    links.forEach(function (link) {
      var item = resultItem(link);
      if (seen.indexOf(item) !== -1) return;
      seen.push(item);
      entries.push({ link: link, item: item });
    });
    return entries;
  }

  /** Le résultat vient-il du journal de l'article ? */
  function fromSource(entry, source) {
    var wanted = normalize(source);
    if (!wanted) return false;
    var named = entry.item.querySelector(".source-name, [class*='source-name'], [class*='sourceName'], [class*='SourceName']");
    var text = " " + normalize(named ? textOf(named) : textOf(entry.item)) + " ";
    if (text.indexOf(" " + wanted + " ") !== -1) return true;
    // « Le Télégramme » / « Télégramme (Le) », « Les Échos » / « Echos » : sans l'article.
    var bare = wanted.replace(/^(le|la|les|l) /, "");
    return bare !== wanted && bare.length >= 4 && text.indexOf(" " + bare + " ") !== -1;
  }

  function wordSet(text) {
    return normalize(text)
      .split(" ")
      .filter(function (word) {
        return word.length >= 3;
      });
  }

  /** Proximité de deux titres, de 0 à 1. */
  function similarity(a, b) {
    if (normalize(a) === normalize(b)) return 1;
    var wordsA = wordSet(a);
    var wordsB = wordSet(b);
    if (!wordsA.length || !wordsB.length) return 0;
    var common = wordsA.filter(function (word) {
      return wordsB.indexOf(word) !== -1;
    }).length;
    return common / (wordsA.length + wordsB.length - common);
  }

  /**
   * Parmi plusieurs résultats, celui à ouvrir : le premier s'ils portent tous
   * le même titre (éditions papier et web), sinon celui dont le titre est
   * nettement le plus proche. null si aucun ne se distingue.
   */
  function bestByTitle(entries, title) {
    var titles = entries.map(function (entry) {
      return textOf(entry.link);
    });
    var same = titles.every(function (text) {
      return normalize(text) === normalize(titles[0]);
    });
    if (same) return entries[0];
    var scored = entries
      .map(function (entry, index) {
        return { entry: entry, score: similarity(titles[index], title) };
      })
      .sort(function (a, b) {
        return b.score - a.score;
      });
    if (scored[0].score >= 0.5 && scored[0].score > scored[1].score) return scored[0].entry;
    return null;
  }

  /** Recherche précise : titre complet ou mots de l'adresse de l'article. */
  function preciseQuery(pending) {
    var query = pending.queries[pending.attempt];
    return pending.attempt === 0 || (Boolean(pending.url) && query === "TIT_HEAD=" + slugKeywords(pending.url));
  }

  /** Un résultat isolé peut-il s'ouvrir sans vérification ? */
  function trustSingle(entry, pending) {
    if (!normalize(pending.source) || fromSource(entry, pending.source) || preciseQuery(pending)) return true;
    return similarity(textOf(entry.link), pending.query) >= 0.5;
  }

  /** Décide quoi faire de plusieurs résultats. */
  function chooseAmong(entries, pending) {
    if (!normalize(pending.source)) {
      var best = bestByTitle(entries, pending.query);
      return best ? { open: best } : { list: true };
    }
    var fromMedia = entries.filter(function (entry) {
      return fromSource(entry, pending.source);
    });
    if (fromMedia.length === 1) return { open: fromMedia[0] };
    if (!fromMedia.length) return { list: true, noMedia: true };
    var chosen = bestByTitle(fromMedia, pending.query);
    return chosen ? { open: chosen } : { filter: fromMedia };
  }

  /** Masque les résultats des autres journaux ; renvoie de quoi les réafficher. */
  function filterResults(entries, keep) {
    var hidden = entries.filter(function (entry) {
      return keep.indexOf(entry) === -1;
    });
    hidden.forEach(function (entry) {
      entry.item.setAttribute("data-presse-bnf-masque", "");
      entry.item.style.display = "none";
    });
    return function () {
      hidden.forEach(function (entry) {
        entry.item.removeAttribute("data-presse-bnf-masque");
        entry.item.style.display = "";
      });
    };
  }

  function readCount() {
    var element = document.querySelector(".resultOperations-count");
    if (!element || !/\d/.test(element.textContent)) return null;
    return parseInt(element.textContent.replace(/\D/g, ""), 10);
  }

  function handleResults(pending) {
    return waitFor(function () {
      return readCount() !== null || document.querySelector("a.docList-links");
    }).then(function () {
      var count = readCount();
      var links = Array.prototype.slice.call(document.querySelectorAll("a.docList-links"));

      if (count === null && !links.length) {
        showBanner("page de résultats non reconnue", [
          { text: "Le script n'a trouvé ni le nombre de résultats ni la liste des articles. Europresse a peut-être changé ses pages." },
          { text: "Recherche lancée :" },
        ].concat(triedLines(pending)));
        return storageDelete();
      }

      if (count === 0 || (count === null && !links.length)) return noResult(pending);

      return waitFor(function () {
        var found = document.querySelectorAll("a.docList-links");
        return found.length ? found : null;
      }).then(function (found) {
        var all = resultEntries(found ? Array.prototype.slice.call(found) : []);
        var entries = all.filter(function (entry) {
          return plausibleDate(entry, pending.published);
        });
        if (all.length && !entries.length) {
          // Seulement des articles d'une autre époque, au titre voisin : on cherche autrement.
          pending.sawOld = true;
          return noResult(pending);
        }
        return storageDelete().then(function () {
          if (!entries.length) return;
          if (entries.length === 1 || (count === 1 && all.length === 1)) {
            var only = entries[0];
            if (trustSingle(only, pending)) {
              only.link.click();
            } else {
              showBanner("un seul résultat, à vérifier", [
                {
                  text:
                    "Il ne vient pas de « " + pending.source + " » et son titre diffère : il ne s'ouvre pas automatiquement.",
                },
              ]);
            }
            return;
          }
          var media = "« " + pending.source + " »";
          var decision = chooseAmong(entries, pending);
          if (decision.open) {
            decision.open.link.click();
          } else if (decision.filter) {
            var showAll = filterResults(entries, decision.filter);
            showBanner(decision.filter.length + " articles de " + media, [
              { text: "Les résultats des autres journaux sont masqués : choisissez dans la liste." },
            ], { label: "Afficher tous les résultats", run: showAll });
          } else if (decision.noMedia) {
            showBanner("aucun article de " + media + " parmi les résultats", [
              { text: entries.length + " articles d'autres journaux : la liste reste affichée." },
            ]);
          } else {
            showBanner(entries.length + " résultats", [{ text: "Plusieurs articles correspondent : choisissez dans la liste." }]);
          }
        });
      });
    });
  }

  /** Aucun résultat utile : recherche suivante, ou bandeau d'explication. */
  function noResult(pending) {
    if (pending.attempt + 1 < pending.queries.length) {
      pending.attempt += 1;
      return savePending(pending).then(function () {
        if (!submitQuery(pending.queries[pending.attempt], dateRangeFor(pending.published))) return storageDelete();
      });
    }
    var lines = [];
    var age = hoursSince(pending.published);
    if (age !== null && age < 24) {
      var label = age < 1 ? "il y a moins d'une heure" : "il y a " + Math.round(age) + " h";
      lines.push({
        text: "Article publié " + label + " : Europresse l'ajoute souvent avec plusieurs heures de décalage. Réessayez plus tard.",
      });
    } else {
      lines.push({ text: "Cet article n'est peut-être pas repris par Europresse, ou sous un autre titre." });
    }
    if (pending.sawOld) lines.push({ text: "Des articles plus anciens au titre voisin ont été écartés." });
    lines.push({ text: "Recherches essayées :" });
    showBanner("article introuvable dans Europresse", lines.concat(triedLines(pending)));
    return storageDelete();
  }

  /** Page d'Europresse signalant une session absente ou expirée. */
  function sessionLost() {
    return /ErrorCode=4000112/i.test(location.search) || location.pathname.toLowerCase().indexOf("/login") === 0;
  }

  /** Entrée officielle de la BnF vers Europresse : rouvre la session. */
  function reconnect() {
    location.href = AUTH_URL;
  }

  var MENU_CSS =
    ":host{all:initial}" +
    "button,a{font:500 15px/1.2 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;-webkit-tap-highlight-color:transparent;cursor:pointer}" +
    ".toggle{position:fixed;z-index:2147483646;background:#1c1b19;color:#faf9f6;border:0;border-radius:999px;padding:0 15px;min-height:42px;" +
    "box-shadow:0 6px 20px rgba(0,0,0,.3)}" +
    ".sheet{position:fixed;z-index:2147483647;overflow:auto;background:#faf9f6;color:#1c1b19;border-radius:14px;padding:14px;" +
    "box-shadow:0 10px 40px rgba(0,0,0,.35);font:14px/1.45 -apple-system,BlinkMacSystemFont,system-ui,sans-serif}" +
    ".sheet[hidden],.toggle[hidden]{display:none}" +
    ".item{display:flex;align-items:center;justify-content:center;width:100%;box-sizing:border-box;min-height:46px;margin:0 0 8px;padding:0 14px;" +
    "border:1px solid #d9d4ca;border-radius:10px;background:#fff;color:#1c1b19;text-decoration:none;text-align:center}" +
    ".item:active{background:#ece8df}" +
    ".item.main{background:#1c1b19;border-color:#1c1b19;color:#faf9f6}" +
    ".label{margin:10px 0 4px;font-size:12px;color:#6b665e}" +
    ".url{margin:0 0 8px;padding:8px;border-radius:6px;background:#efebe3;font:12px/1.4 ui-monospace,Menlo,monospace;" +
    "word-break:break-all;-webkit-user-select:all;user-select:all}" +
    ".row{display:flex;gap:8px}.row .item{margin:0}";

  /**
   * Menu « Presse BnF » en bas à gauche des pages d'Europresse : retour au
   * fil, reconnexion à la BnF, adresse complète de la page (Safari sur
   * iPhone n'affiche que le nom du site).
   */
  function startMenu(options) {
    var settings = options || {};
    if (!document.body || document.getElementById("presse-bnf-menu")) return;
    var host = document.createElement("div");
    host.id = "presse-bnf-menu";
    var root = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;
    var style = document.createElement("style");
    style.textContent = MENU_CSS;

    var toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "toggle";
    toggle.textContent = "Presse BnF";
    toggle.setAttribute("aria-label", "Menu Presse BnF : retour au fil, reconnexion, adresse de la page");
    toggle.setAttribute("aria-expanded", "false");

    var sheet = document.createElement("div");
    sheet.className = "sheet";
    sheet.hidden = true;
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-label", "Presse BnF");

    var back = document.createElement("a");
    back.className = "item main";
    back.href = APP_URL;
    back.textContent = "‹ Retour au fil";

    var login = document.createElement("button");
    login.type = "button";
    login.className = "item";
    login.textContent = settings.reconnectLabel || "Se reconnecter à la BnF";
    login.addEventListener("click", settings.reconnect || reconnect);

    var label = document.createElement("div");
    label.className = "label";
    label.textContent = "Adresse de cette page";
    var address = document.createElement("div");
    address.className = "url";

    var row = document.createElement("div");
    row.className = "row";
    var copy = document.createElement("button");
    copy.type = "button";
    copy.className = "item";
    copy.textContent = "Copier l'adresse";
    copy.addEventListener("click", function () {
      var done = function (ok) {
        copy.textContent = ok ? "Adresse copiée" : "Sélectionnez l'adresse";
        if (!ok) {
          var range = document.createRange();
          range.selectNodeContents(address);
          var selection = window.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
        }
      };
      try {
        navigator.clipboard.writeText(location.href).then(
          function () {
            done(true);
          },
          function () {
            done(false);
          },
        );
      } catch (error) {
        done(false);
      }
    });
    var close = document.createElement("button");
    close.type = "button";
    close.className = "item";
    close.textContent = "Fermer";

    function setOpen(open) {
      sheet.hidden = !open;
      toggle.hidden = open;
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) {
        address.textContent = location.href;
        copy.textContent = "Copier l'adresse";
      }
    }
    toggle.addEventListener("click", function () {
      setOpen(true);
    });
    close.addEventListener("click", function () {
      setOpen(false);
    });
    // Un toucher ailleurs dans la page referme le menu.
    document.addEventListener(
      "click",
      function (event) {
        if (!sheet.hidden && event.target !== host) setOpen(false);
      },
      true,
    );

    row.appendChild(copy);
    row.appendChild(close);
    sheet.appendChild(back);
    sheet.appendChild(login);
    sheet.appendChild(label);
    sheet.appendChild(address);
    sheet.appendChild(row);
    root.appendChild(style);
    root.appendChild(toggle);
    root.appendChild(sheet);
    document.body.appendChild(host);
    fitToScreen(toggle, "bottom-left");
    fitToScreen(sheet, "sheet");
  }

  function onEuropresse(isProxyLogin) {
    if (!isProxyLogin) {
      hideHighlights();
      startMenu();
    }
    if (!isProxyLogin) {
      // Page d'article : mode lecture direct. Autres pages : article affiché dans la page (aperçu).
      startReader(/^\/document\//i.test(location.pathname)).catch(function () {
        /* La page d'origine reste affichée. */
      });
    }
    var fromHash = readHandoff();
    var ready = fromHash
      ? savePending(fromHash).then(function () {
          return fromHash;
        })
      : loadPending();

    return ready.then(function (pending) {
      // Page de connexion du proxy BnF : la demande est notée, on attend la connexion.
      if (isProxyLogin) return;
      if (!pending) {
        if (sessionLost()) {
          showBanner(
            "connexion BnF perdue",
            [{ text: "Europresse ne reconnaît plus votre session BnF. Reconnectez-vous avec votre compte lecteur." }],
            { label: "Se reconnecter à la BnF", run: reconnect },
          );
        }
        return;
      }

      var path = location.pathname.toLowerCase();

      // Session Europresse expirée ou absente : passage par l'entrée officielle de la BnF.
      if (/ErrorCode=4000112/i.test(location.search) || path.indexOf("/login") === 0) {
        if (pending.authTried) return storageDelete();
        pending.authTried = true;
        return savePending(pending).then(function () {
          location.href = AUTH_URL;
        });
      }

      if (path === "/pdf") {
        location.href = "/Search/Reading";
        return;
      }

      var onResults = path.indexOf("/search/result") === 0;
      var onSearch = SEARCH_PAGES.some(function (page) {
        return path.indexOf(page) === 0;
      });
      if (pending.stage === "search" && (onResults || onSearch)) return runSearch(pending);
      if (pending.stage === "results" && onResults) return handleResults(pending);
      if (path.indexOf("/access/") === 0) return; // redirection d'Europresse en cours

      if (pending.stage === "results") {
        showBanner("Europresse n'a pas affiché de résultats", [
          { text: "Page atteinte : " + location.pathname },
          { text: "Recherche lancée :" },
        ].concat(triedLines(pending)));
        return storageDelete();
      }

      // Page inattendue (accueil…) : recherche sur place si possible, sinon retour à la page de recherche.
      return waitFor(function () {
        return document.getElementById("Keywords") || document.getElementById("NativeQuery");
      }, 4000).then(function (field) {
        if (field) return runSearch(pending);
        if (!pending.redirected) {
          pending.redirected = true;
          return savePending(pending).then(function () {
            location.href = "/Search/Reading";
          });
        }
        showBanner("page Europresse inattendue", [
          { text: "Le script attendait la page de recherche et a trouvé : " + location.pathname },
          { text: "Le titre est dans le presse-papiers : collez-le dans la recherche." },
        ]);
        return storageDelete();
      });
    });
  }

  /* ------------------------------- Mediapart ------------------------------ */

  /** Adresse d'une page de Mediapart au travers du proxy (www.mediapart.fr → www-mediapart-fr.bnf.idm.oclc.org). */
  function mediapartViaProxy(url) {
    try {
      var parsed = new URL(url);
      if (!/(^|\.)mediapart\.fr$/i.test(parsed.hostname)) return null;
      var host = parsed.hostname.toLowerCase().replace(/-/g, "--").replace(/\./g, "-");
      return "https://" + host + ".bnf.idm.oclc.org" + parsed.pathname + parsed.search;
    } catch (error) {
      return null;
    }
  }

  /** Repasse par l'entrée Mediapart de la BnF, puis revient à la page en cours. */
  function reactivateMediapart() {
    var back = /^\/licence/i.test(location.pathname)
      ? Promise.resolve()
      : gmSet(MEDIAPART_KEY, JSON.stringify({ url: "https://www.mediapart.fr" + location.pathname + location.search, at: Date.now() }));
    back.then(function () {
      // Après « url= », EZproxy attend l'adresse telle quelle (encodée : page « Database Menu »).
      location.href = EZPROXY_LOGIN + MEDIAPART_LICENCE_URL;
    });
  }

  /**
   * Après la page d'entrée « licence » (ou la page où Mediapart y renvoie),
   * ouvre l'article demandé dans l'application, au travers du proxy.
   */
  function onMediapart() {
    startMenu({ reconnectLabel: "Réactiver l'accès Mediapart", reconnect: reactivateMediapart });
    var hash = location.hash ? location.hash.slice(1) : "";
    var fromHash = null;
    if (hash.indexOf(PARAMS.article + "=") !== -1) {
      fromHash = new URLSearchParams(hash).get(PARAMS.article);
      try {
        history.replaceState(history.state, "", location.pathname + location.search);
      } catch (error) {
        /* adresse laissée telle quelle */
      }
    }
    var ready = fromHash
      ? Promise.resolve({ url: fromHash, at: Date.now() })
      : gmGet(MEDIAPART_KEY).then(function (raw) {
          try {
            return typeof raw === "string" ? JSON.parse(raw) : raw;
          } catch (error) {
            return null;
          }
        });
    return ready.then(function (pending) {
      if (!pending || !pending.url || !(Date.now() - pending.at < PENDING_TTL_MS)) return;
      var target = mediapartViaProxy(pending.url);
      return gmDelete(MEDIAPART_KEY).then(function () {
        if (!target || new URL(target).pathname === location.pathname) return; // article déjà affiché
        showBanner("accès Mediapart via la BnF", [{ text: "Entrée Mediapart de la BnF franchie : ouverture de l'article…" }]);
        // Laisse la page d'entrée enregistrer l'accès avant de partir.
        setTimeout(function () {
          location.href = target;
        }, 1500);
      });
    });
  }

  /* ----------------------------- Mode lecture ----------------------------- */

  var READER_KEY = "presse-bnf:lecture";
  var READER_SIZES = [15, 16, 17, 18, 19, 20, 22, 24, 26];
  var READER_DEFAULT_SIZE = 19;
  var THEMES = {
    clair: { bg: "#faf9f6", fg: "#1c1b19", muted: "#6b6863", line: "#e4e0d8", accent: "#a3261c", label: "Clair" },
    sepia: { bg: "#f3ead6", fg: "#3a2e1f", muted: "#7b6a52", line: "#e0d3b6", accent: "#94400f", label: "Sépia" },
    sombre: { bg: "#141414", fg: "#e9e6e0", muted: "#9b978f", line: "#2d2c29", accent: "#ff8f7a", label: "Sombre" },
  };
  var THEME_ORDER = ["clair", "sepia", "sombre"];
  var MONTH_LABELS = [
    "janvier", "février", "mars", "avril", "mai", "juin",
    "juillet", "août", "septembre", "octobre", "novembre", "décembre",
  ];
  // Repères des pages d'article d'Europresse, puis repli sur le bloc le plus riche en paragraphes.
  var READER_SELECTORS = {
    body: [".DocText", ".docText", "#docText", ".rdp__DocText", ".docOcurrContainer article", "article"],
    title: [".titreArticleVisu", ".titreArticle", ".rdp__articletitle", ".docTitle", "h1"],
    source: [".DocPublicationName", ".rdp__DocPublicationName", ".source-name", ".publiName"],
    header: [".DocHeader", ".rdp__DocHeader", ".docHeader"],
    subtitle: [".rdp__subtitle", ".docSubTitle", ".sousTitreArticle", ".chapeau"],
    authors: [".docAuthors", ".rdp__authors", ".docAuthor", ".auteur"],
  };
  var BLOCK_TAGS = { P: 1, H2: 1, H3: 1, H4: 1, BLOCKQUOTE: 1, UL: 1, OL: 1, LI: 1, FIGURE: 1, FIGCAPTION: 1 };
  var INLINE_TAGS = { STRONG: 1, B: 1, EM: 1, I: 1, A: 1, BR: 1, SUB: 1, SUP: 1 };
  var SKIP_TAGS = {
    SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, BUTTON: 1, INPUT: 1, SELECT: 1, TEXTAREA: 1,
    SVG: 1, NAV: 1, IFRAME: 1, FORM: 1, OBJECT: 1, EMBED: 1, LINK: 1, META: 1,
  };
  var CONTAINER_TAGS = { DIV: 1, SECTION: 1, ARTICLE: 1, TD: 1, MAIN: 1, CENTER: 1 };

  var NBSP = String.fromCharCode(160);

  /** Espaces insécables à la française : « 2 % », « Paris : », « ? », guillemets. */
  function frenchSpacing(text) {
    return text
      .replace(/ +([:;!?%»])/g, NBSP + "$1")
      .replace(/« +/g, "«" + NBSP);
  }

  function squash(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }

  function pick(selectors) {
    for (var i = 0; i < selectors.length; i++) {
      var element = document.querySelector(selectors[i]);
      if (element && squash(textOf(element))) return element;
    }
    return null;
  }

  /** Bloc le plus riche en paragraphes (repli si les repères d'Europresse changent). */
  function densestBlock() {
    var scores = new Map();
    var best = null;
    var bestScore = 0;
    Array.prototype.forEach.call(document.querySelectorAll("p"), function (paragraph) {
      if (paragraph.closest("nav, footer, aside, form")) return;
      var length = squash(textOf(paragraph)).length;
      if (length < 40) return;
      var parent = paragraph.parentElement;
      [parent, parent && parent.parentElement].forEach(function (element, depth) {
        if (!element || element === document.body || element === document.documentElement) return;
        var score = (scores.get(element) || 0) + (depth === 0 ? length : length / 2);
        scores.set(element, score);
        if (score > bestScore) {
          bestScore = score;
          best = element;
        }
      });
    });
    return best;
  }

  /**
   * Bloc du texte de l'article, ou null. `strict` : repères d'Europresse
   * seulement (pages de résultats : la liste ne doit pas passer pour un
   * article) ; `minChars` : longueur minimale du texte.
   */
  function articleBody(strict, minChars) {
    var min = minChars || 300;
    for (var i = 0; i < READER_SELECTORS.body.length; i++) {
      if (strict && READER_SELECTORS.body[i] === "article") continue;
      var candidates = document.querySelectorAll(READER_SELECTORS.body[i]);
      for (var j = 0; j < candidates.length; j++) {
        if (candidates[j].querySelector("a.docList-links")) continue;
        if (squash(textOf(candidates[j])).length >= min) return candidates[j];
      }
    }
    if (strict) return null;
    var dense = densestBlock();
    return dense && squash(textOf(dense)).length >= min ? dense : null;
  }

  /** Empreinte du texte affiché, pour repérer un changement d'article. */
  function signatureOf(body) {
    var text = squash(textOf(body));
    return text.length + ":" + text.slice(0, 160);
  }

  /** Premier repère trouvé autour du texte (même bloc), sinon dans toute la page. */
  function pickNear(selectors, body) {
    var scope = body.parentElement;
    for (var level = 0; scope && scope !== document.body && level < 4; level++) {
      for (var i = 0; i < selectors.length; i++) {
        var found = scope.querySelector(selectors[i]);
        if (found && squash(textOf(found))) return found;
      }
      scope = scope.parentElement;
    }
    return pick(selectors);
  }

  /** Copie épurée du texte : paragraphes, intertitres, citations, listes, liens, images. */
  function cleanNodes(source, target) {
    Array.prototype.forEach.call(source.childNodes, function (node) {
      if (node.nodeType === 3) {
        target.appendChild(document.createTextNode(frenchSpacing(node.nodeValue)));
        return;
      }
      if (node.nodeType !== 1) return;
      var tag = node.tagName.toUpperCase();
      if (SKIP_TAGS[tag] || node.getAttribute("aria-hidden") === "true") return;
      if (tag === "H1") tag = "H2";
      if (tag === "H5" || tag === "H6") tag = "H4";
      if (tag === "IMG") {
        if (!node.src || /^data:/.test(node.src)) return;
        var image = document.createElement("img");
        image.src = node.src;
        image.alt = node.alt || "";
        image.loading = "lazy";
        target.appendChild(image);
        return;
      }
      if (BLOCK_TAGS[tag] || INLINE_TAGS[tag]) {
        var copy = document.createElement(tag);
        if (tag === "A") {
          var href = node.getAttribute("href");
          if (href && !/^\s*javascript:/i.test(href) && href.charAt(0) !== "#") copy.setAttribute("href", node.href);
        }
        cleanNodes(node, copy);
        target.appendChild(copy);
        return;
      }
      if (CONTAINER_TAGS[tag]) {
        // Bloc générique : il devient un paragraphe s'il ne contient que du texte.
        var hasBlocks = node.querySelector("p, div, h1, h2, h3, h4, ul, ol, blockquote, table, section, article, figure");
        var box = hasBlocks ? document.createDocumentFragment() : document.createElement("p");
        cleanNodes(node, box);
        target.appendChild(box);
        return;
      }
      cleanNodes(node, target); // span, mark, font… : seul leur contenu est gardé.
    });
  }

  /** Date lisible (« 9 décembre 2026 ») trouvée dans un texte, ou "". */
  function readableDate(text) {
    var match = DATE_PATTERN.exec(normalize(text));
    return match ? Number(match[1]) + " " + MONTH_LABELS[MONTHS[match[2]]] + " " + match[3] : "";
  }

  /**
   * Extrait l'article de la page Europresse, ou null si la page n'en contient
   * pas. `strict` : repères d'Europresse seulement ; `relaxed` : textes courts
   * acceptés (demande explicite du lecteur).
   */
  function extractArticle(options) {
    var settings = options || {};
    var body = articleBody(settings.strict, settings.relaxed ? 120 : 300);
    if (!body) return null;
    var find = settings.strict
      ? function (selectors) {
          return pickNear(selectors, body);
        }
      : pick;
    var titleElement = find(READER_SELECTORS.title);
    var title = titleElement ? squash(textOf(titleElement)) : squash(document.title);
    var sourceElement = find(READER_SELECTORS.source);
    var headerElement = find(READER_SELECTORS.header);
    var subtitleElement = find(READER_SELECTORS.subtitle);
    var authorsElement = find(READER_SELECTORS.authors);

    var content = document.createElement("div");
    cleanNodes(body, content);
    // Retire ce qui est déjà affiché dans l'en-tête (titre, journal, date, auteurs, chapô).
    var known = [title, sourceElement, headerElement, subtitleElement, authorsElement]
      .map(function (item) {
        return normalize(typeof item === "string" ? item : item ? textOf(item) : "");
      })
      .filter(Boolean);
    Array.prototype.slice.call(content.children, 0, 8).forEach(function (child) {
      if (known.indexOf(normalize(textOf(child))) !== -1) child.remove();
    });
    Array.prototype.forEach.call(content.querySelectorAll("p, li, h2, h3, h4"), function (element) {
      if (!squash(element.textContent) && !element.querySelector("img")) element.remove();
    });
    var words = squash(content.textContent).split(" ").length;
    if (words < (settings.relaxed ? 25 : 60)) return null;

    var subtitle = subtitleElement ? squash(textOf(subtitleElement)) : "";
    return {
      title: title,
      source: sourceElement ? squash(textOf(sourceElement)) : "",
      date: readableDate((headerElement ? textOf(headerElement) + " " : "") + textOf(body).slice(0, 400)),
      subtitle: subtitle && normalize(subtitle) !== normalize(title) ? subtitle : "",
      authors: authorsElement ? squash(textOf(authorsElement)) : "",
      minutes: Math.max(1, Math.round(words / 230)),
      content: content,
    };
  }

  function loadReaderPrefs() {
    return gmGet(READER_KEY).then(function (raw) {
      var prefs = {};
      try {
        prefs = (typeof raw === "string" ? JSON.parse(raw) : raw) || {};
      } catch (error) {
        prefs = {};
      }
      return {
        enabled: prefs.enabled !== false,
        size: READER_SIZES.indexOf(prefs.size) !== -1 ? prefs.size : READER_DEFAULT_SIZE,
        theme: THEMES[prefs.theme] ? prefs.theme : null,
      };
    });
  }

  function saveReaderPrefs(prefs) {
    return gmSet(READER_KEY, JSON.stringify(prefs));
  }

  function systemTheme() {
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "sombre" : "clair";
  }

  var READER_CSS =
    ":host{all:initial;display:block}" +
    ".wrap{min-height:100vh;background:var(--bg);color:var(--fg);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif;-webkit-text-size-adjust:100%;text-size-adjust:100%}" +
    ".progress{position:fixed;top:0;left:0;right:0;height:3px;z-index:3;pointer-events:none}" +
    ".progress span{display:block;height:100%;width:0;background:var(--accent)}" +
    ".bar{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:8px;" +
    "padding:calc(env(safe-area-inset-top) + 8px) max(12px,env(safe-area-inset-right)) 8px max(12px,env(safe-area-inset-left));" +
    "background:var(--bg);border-bottom:1px solid var(--line);transition:transform .2s ease}" +
    ".bar.hidden{transform:translateY(-110%)}" +
    ".tools{display:flex;gap:6px}" +
    "button{font:500 15px/1 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;color:var(--fg);background:transparent;" +
    "border:1px solid var(--line);border-radius:8px;min-height:38px;min-width:40px;padding:0 10px;cursor:pointer;-webkit-tap-highlight-color:transparent}" +
    "button:active{background:var(--line)}" +
    "button:disabled{opacity:.35}" +
    ".page{box-sizing:border-box;max-width:40em;margin:0 auto;font-size:var(--size);" +
    "padding:24px max(20px,env(safe-area-inset-right)) calc(40px + env(safe-area-inset-bottom)) max(20px,env(safe-area-inset-left))}" +
    ".kicker{margin:0 0 12px;font:600 12px/1.4 -apple-system,system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}" +
    "h1{margin:0 0 .55em;font:700 1.55em/1.2 'Iowan Old Style',Palatino,Georgia,serif;letter-spacing:-.01em}" +
    ".standfirst{margin:0 0 1em;font:500 1.08em/1.5 'Iowan Old Style',Palatino,Georgia,serif}" +
    ".byline{margin:0 0 1.5em;padding-bottom:1.1em;border-bottom:1px solid var(--line);font:14px/1.45 -apple-system,system-ui,sans-serif;color:var(--muted)}" +
    ".body{font-family:'Iowan Old Style',Palatino,Georgia,serif;line-height:1.65;-webkit-hyphens:auto;hyphens:auto;overflow-wrap:break-word}" +
    ".body p{margin:0 0 1em}" +
    ".body h2,.body h3,.body h4{margin:1.6em 0 .5em;font-size:1.12em;line-height:1.3}" +
    ".body blockquote{margin:1.2em 0;padding-left:1em;border-left:3px solid var(--accent);font-style:italic}" +
    ".body ul,.body ol{padding-left:1.3em;margin:0 0 1em}" +
    ".body img{display:block;max-width:100%;height:auto;margin:1em auto;border-radius:4px}" +
    ".body figcaption{font:13px/1.4 -apple-system,system-ui,sans-serif;color:var(--muted)}" +
    ".body a{color:var(--accent)}" +
    ".end{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin-top:2em;padding-top:1.2em;" +
    "border-top:1px solid var(--line);font:13px/1.4 -apple-system,system-ui,sans-serif;color:var(--muted)}" +
    ".pill{position:fixed;right:max(14px,env(safe-area-inset-right));bottom:calc(14px + env(safe-area-inset-bottom));z-index:2147483647;" +
    "background:#1c1b19;color:#faf9f6;border:0;border-radius:999px;padding:0 16px;min-height:44px;box-shadow:0 6px 20px rgba(0,0,0,.3)}";

  function element(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function button(label, title, onClick) {
    var node = element("button", "", label);
    node.type = "button";
    if (title) {
      node.title = title;
      node.setAttribute("aria-label", title);
    }
    node.addEventListener("click", onClick);
    return node;
  }

  /**
   * Mode lecture. Page d'article (`/Document/…`) : il s'ouvre dès que le texte
   * est trouvé, et le bouton « Mode lecture » reste proposé dans tous les cas.
   * Autres pages (résultats) : un article affiché dans la page est repéré au
   * fil de la navigation ; il s'ouvre en mode lecture quand on vient de choisir
   * un résultat, sinon le bouton est proposé.
   */
  function startReader(isDocumentPage) {
    var host = document.createElement("div");
    host.id = "presse-bnf-reader";
    var root = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;
    var pageStyle = document.createElement("style");
    var viewport = document.querySelector('meta[name="viewport"]');
    var originalViewport = viewport ? viewport.getAttribute("content") : null;
    var article = null;
    var prefs = null;
    var active = false;
    var pill = null;
    var page = null;
    var signature = "";
    var lastResultClick = 0;
    var listScroll = 0;

    function setViewport(reading) {
      if (reading) {
        if (!viewport) {
          viewport = document.createElement("meta");
          viewport.name = "viewport";
          (document.head || document.documentElement).appendChild(viewport);
        }
        viewport.setAttribute("content", "width=device-width, initial-scale=1, viewport-fit=cover");
      } else if (viewport) {
        if (originalViewport === null) {
          viewport.remove();
          viewport = null;
        } else {
          viewport.setAttribute("content", originalViewport);
        }
      }
    }

    function applyTheme() {
      var theme = THEMES[prefs.theme || systemTheme()];
      var wrap = root.querySelector(".wrap");
      ["bg", "fg", "muted", "line", "accent"].forEach(function (key) {
        wrap.style.setProperty("--" + key, theme[key]);
      });
      wrap.style.setProperty("--size", prefs.size + "px");
      pageStyle.textContent =
        "html.presse-bnf-lecture,html.presse-bnf-lecture body{background:" + theme.bg + "!important;margin:0!important;padding:0!important;" +
        "overflow:visible!important;height:auto!important;min-width:0!important;width:auto!important}" +
        "html.presse-bnf-lecture body>*:not(#presse-bnf-reader):not(#presse-bnf-banner){display:none!important}";
      var themeButton = root.querySelector("[data-act=theme]");
      if (themeButton) themeButton.textContent = theme.label;
      var smaller = root.querySelector("[data-act=smaller]");
      var bigger = root.querySelector("[data-act=bigger]");
      if (smaller) smaller.disabled = prefs.size === READER_SIZES[0];
      if (bigger) bigger.disabled = prefs.size === READER_SIZES[READER_SIZES.length - 1];
    }

    function resize(step) {
      var index = READER_SIZES.indexOf(prefs.size) + step;
      if (index < 0 || index >= READER_SIZES.length) return;
      prefs.size = READER_SIZES[index];
      applyTheme();
      saveReaderPrefs(prefs);
    }

    function nextTheme() {
      var current = prefs.theme || systemTheme();
      prefs.theme = THEME_ORDER[(THEME_ORDER.indexOf(current) + 1) % THEME_ORDER.length];
      applyTheme();
      saveReaderPrefs(prefs);
    }

    function goToFeed() {
      location.href = APP_URL;
    }

    function goBack() {
      if (isDocumentPage) history.back();
      else setActive(false, false); // retour à la liste des résultats
    }

    function build() {
      var style = element("style");
      style.textContent = READER_CSS;
      var wrap = element("div", "wrap");
      wrap.setAttribute("lang", "fr");
      var progress = element("div", "progress");
      progress.appendChild(element("span"));
      var bar = element("div", "bar");
      var nav = element("div", "tools");
      nav.appendChild(
        button("‹ Retour", isDocumentPage ? "Revenir à la page précédente" : "Revenir à la liste des résultats", goBack),
      );
      nav.appendChild(button("Fil", "Retour au fil Presse BnF", goToFeed));
      bar.appendChild(nav);
      var tools = element("div", "tools");
      var smaller = button("A−", "Texte plus petit", function () {
        resize(-1);
      });
      smaller.setAttribute("data-act", "smaller");
      var bigger = button("A+", "Texte plus grand", function () {
        resize(1);
      });
      bigger.setAttribute("data-act", "bigger");
      var theme = button("Clair", "Changer de thème", nextTheme);
      theme.setAttribute("data-act", "theme");
      tools.appendChild(smaller);
      tools.appendChild(bigger);
      tools.appendChild(theme);
      bar.appendChild(tools);
      page = element("main", "page");

      wrap.appendChild(progress);
      wrap.appendChild(bar);
      wrap.appendChild(page);
      root.appendChild(style);
      root.appendChild(wrap);

      // Barre masquée en descendant, réaffichée en remontant ; progression de lecture.
      var lastY = window.scrollY;
      window.addEventListener(
        "scroll",
        function () {
          if (!active) return;
          var y = window.scrollY;
          if (y > lastY + 8 && y > 120) bar.classList.add("hidden");
          else if (y < lastY - 8) bar.classList.remove("hidden");
          lastY = y;
          var max = document.documentElement.scrollHeight - window.innerHeight;
          progress.firstChild.style.width = (max > 0 ? Math.min(100, (y / max) * 100) : 100) + "%";
        },
        { passive: true },
      );
    }

    /** Affiche l'article dans la page de lecture. */
    function show(found) {
      article = found;
      if (!page) build();
      page.textContent = "";
      var kicker = [article.source, article.date].filter(Boolean).join(" · ");
      if (kicker) page.appendChild(element("p", "kicker", kicker));
      page.appendChild(element("h1", "", frenchSpacing(article.title)));
      if (article.subtitle) page.appendChild(element("p", "standfirst", frenchSpacing(article.subtitle)));
      var byline = [article.authors, article.minutes + " min de lecture"].filter(Boolean).join(" · ");
      page.appendChild(element("p", "byline", byline));
      var body = element("div", "body");
      body.appendChild(article.content);
      page.appendChild(body);
      var end = element("div", "end");
      end.appendChild(element("span", "", "Lu via Europresse · BnF"));
      var endTools = element("div", "tools");
      endTools.appendChild(button("‹ Fil", "Retour au fil Presse BnF", goToFeed));
      endTools.appendChild(
        button("Version d'origine", "Afficher la page d'origine d'Europresse", function () {
          setActive(false, true);
        }),
      );
      endTools.appendChild(
        button("↑ Haut", "Revenir en haut de l'article", function () {
          window.scrollTo(0, 0);
        }),
      );
      end.appendChild(endTools);
      page.appendChild(end);
    }

    function showPill() {
      if (!pill) {
        pill = document.createElement("div");
        pill.id = "presse-bnf-reader-pill";
        var pillRoot = pill.attachShadow ? pill.attachShadow({ mode: "open" }) : pill;
        var style = element("style");
        style.textContent = READER_CSS;
        var pillButton = button("Mode lecture", "Afficher l'article en mode lecture", openFromPill);
        pillButton.className = "pill";
        pillRoot.appendChild(style);
        pillRoot.appendChild(pillButton);
        (document.body || document.documentElement).appendChild(pill);
        fitToScreen(pillButton, "bottom");
      }
      pill.style.display = "";
    }

    function hidePill() {
      if (pill) pill.style.display = "none";
    }

    /** Bouton « Mode lecture » : nouvelle lecture de la page, textes courts acceptés. */
    function openFromPill() {
      var found = extractArticle({ strict: !isDocumentPage, relaxed: true }) || article;
      if (!found) {
        showBanner("mode lecture indisponible ici", [
          { text: "Le texte de l'article n'a pas été reconnu sur cette page." },
          { text: "Adresse : " + location.href, mono: true },
          { text: "Une capture d'écran de cette page permettra d'adapter le script." },
        ]);
        return;
      }
      if (found !== article) show(found);
      setActive(true, true);
    }

    function setActive(on, remember) {
      var reading = document.documentElement.classList.contains("presse-bnf-lecture");
      active = on;
      if (on) {
        if (!host.isConnected) {
          document.body.appendChild(host);
          (document.head || document.documentElement).appendChild(pageStyle);
        }
        hidePill();
        if (!reading) listScroll = window.scrollY;
        document.documentElement.classList.add("presse-bnf-lecture");
        host.style.display = "";
        applyTheme();
      } else {
        document.documentElement.classList.remove("presse-bnf-lecture");
        host.style.display = "none";
        showPill();
      }
      // Un bandeau de la recherche (résultats filtrés…) est masqué pendant la lecture.
      var banner = document.getElementById("presse-bnf-banner");
      if (banner) banner.style.display = on ? "none" : "";
      setViewport(on);
      window.scrollTo(0, on || isDocumentPage ? 0 : listScroll);
      if (remember) {
        prefs.enabled = on;
        saveReaderPrefs(prefs);
      }
    }

    /** Pages de résultats : repère un article affiché dans la page. */
    function check() {
      if (active) return;
      var body = articleBody(true);
      if (!body) {
        signature = "";
        article = null;
        hidePill();
        return;
      }
      var current = signatureOf(body);
      if (current === signature) return;
      var found = extractArticle({ strict: true });
      if (!found) return;
      signature = current;
      show(found);
      // Ouverture directe seulement juste après le choix d'un résultat (par le lecteur ou le script).
      if (prefs.enabled && Date.now() - lastResultClick < 20000) setActive(true, false);
      else showPill();
    }

    function watch() {
      document.addEventListener(
        "click",
        function (event) {
          var target = event.target;
          if (target && target.closest && target.closest("a.docList-links")) lastResultClick = Date.now();
        },
        true,
      );
      var timer = null;
      new MutationObserver(function () {
        if (timer) return;
        timer = setTimeout(function () {
          timer = null;
          check();
        }, 400);
      }).observe(document.documentElement, { childList: true, subtree: true });
      check();
    }

    return loadReaderPrefs().then(function (loaded) {
      prefs = loaded;
      if (!isDocumentPage) {
        watch();
        return;
      }
      // Attente légère du texte (page construite en JavaScript), puis extraction unique.
      return waitFor(articleBody, 6000).then(function (body) {
        var found = body ? extractArticle() : null;
        if (found) show(found);
        if (found && prefs.enabled) setActive(true, false);
        else showPill(); // texte non reconnu : le bouton reste proposé
      });
    });
  }

  /* ------------------------------- Démarrage ------------------------------ */

  try {
    var host = location.hostname;
    if (host === "bnf.idm.oclc.org") {
      onEuropresse(true);
    } else if (/europresse/.test(host)) {
      onEuropresse(false);
    } else if (/mediapart/.test(host)) {
      onMediapart();
    } else {
      onApp();
    }
  } catch (error) {
    /* Le script ne doit jamais gêner la page. */
  }
})();
