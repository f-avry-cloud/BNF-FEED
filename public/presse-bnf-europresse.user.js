// ==UserScript==
// @name         Presse BnF : ouverture automatique dans Europresse
// @namespace    https://presse-bnf.vercel.app/
// @version      1.3.0
// @description  Depuis Presse BnF, lance la recherche du titre dans Europresse (via le proxy de la BnF) et ouvre l'article dès qu'il est identifié.
// @author       Presse BnF
// @match        https://presse-bnf.vercel.app/*
// @match        https://nouveau-europresse-com.bnf.idm.oclc.org/*
// @match        https://nouveau.europresse.com/*
// @match        https://bnf.idm.oclc.org/*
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
 *
 * Tout se passe dans votre navigateur, avec votre propre session BnF.
 * Aucune donnée n'est envoyée ailleurs. Les repères de la page Europresse
 * (Keywords, NativeQuery, btnSearch, DateFilter_DateRange,
 * resultOperations-count, docList-links) sont ceux de l'extension libre
 * Ophirofox.
 */

(function () {
  "use strict";

  var VERSION = "1.3.0";
  var MARK_ATTRIBUTE = "data-presse-bnf-compagnon";
  var STORAGE_KEY = "presse-bnf:pending";
  var PENDING_TTL_MS = 10 * 60 * 1000;
  var WAIT_TIMEOUT_MS = 12000;
  var PARAMS = { query: "presse-bnf-q", source: "presse-bnf-s", url: "presse-bnf-u", published: "presse-bnf-d" };
  // Entrée officielle de la BnF vers Europresse (ouvre la session Europresse).
  var AUTH_URL =
    "https://bnf.idm.oclc.org/login?url=https://nouveau.europresse.com/access/ip/default.aspx?un=D000067U_1";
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

  function storageGet() {
    try {
      if (hasGM("getValue")) return Promise.resolve(GM.getValue(STORAGE_KEY, null));
      if (typeof GM_getValue === "function") return Promise.resolve(GM_getValue(STORAGE_KEY, null));
    } catch (error) {
      /* stockage indisponible */
    }
    return Promise.resolve(null);
  }

  function storageSet(value) {
    try {
      if (hasGM("setValue")) return Promise.resolve(GM.setValue(STORAGE_KEY, value));
      if (typeof GM_setValue === "function") return Promise.resolve(GM_setValue(STORAGE_KEY, value));
    } catch (error) {
      /* stockage indisponible */
    }
    return Promise.resolve();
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

  function onEuropresse(isProxyLogin) {
    if (!isProxyLogin) hideHighlights();
    var fromHash = readHandoff();
    var ready = fromHash
      ? savePending(fromHash).then(function () {
          return fromHash;
        })
      : loadPending();

    return ready.then(function (pending) {
      // Page de connexion du proxy BnF : la demande est notée, on attend la connexion.
      if (!pending || isProxyLogin) return;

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

  /* ------------------------------- Démarrage ------------------------------ */

  try {
    var host = location.hostname;
    if (host === "bnf.idm.oclc.org") {
      onEuropresse(true);
    } else if (/europresse/.test(host)) {
      onEuropresse(false);
    } else {
      onApp();
    }
  } catch (error) {
    /* Le script ne doit jamais gêner la page. */
  }
})();
