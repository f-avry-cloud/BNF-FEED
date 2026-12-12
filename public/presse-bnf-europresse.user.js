// ==UserScript==
// @name         Presse BnF : ouverture automatique dans Europresse
// @namespace    https://presse-bnf.vercel.app/
// @version      1.0.1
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
 *    (au travers du proxy de la BnF) avec le titre de l'article dans le
 *    fragment de l'adresse (#presse-bnf-q=…), jamais transmis aux serveurs.
 *    Le script note aussi la demande dans son propre stockage, pour le cas où
 *    une page de connexion BnF ferait perdre le fragment.
 * 2. Sur Europresse, le script remplit le formulaire de recherche avec le
 *    titre (recherche dans les titres : TIT_HEAD=) et le soumet.
 * 3. Sur la page de résultats, il ouvre l'article s'il n'y a qu'un résultat,
 *    ou celui du bon journal s'il se distingue. Sinon, la liste reste affichée.
 *
 * Tout se passe dans votre navigateur, avec votre propre session BnF.
 * Aucune donnée n'est envoyée ailleurs. Les repères de la page Europresse
 * (Keywords, NativeQuery, DateFilter_DateRange, resultOperations-count,
 * docList-links) sont ceux qu'utilise l'extension libre Ophirofox.
 */

(function () {
  "use strict";

  var VERSION = "1.0.1";
  var MARK_ATTRIBUTE = "data-presse-bnf-compagnon";
  var STORAGE_KEY = "presse-bnf:pending";
  var PENDING_TTL_MS = 10 * 60 * 1000;
  var WAIT_TIMEOUT_MS = 12000;
  var QUERY_PARAM = "presse-bnf-q";
  var SOURCE_PARAM = "presse-bnf-s";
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
        return pending;
      } catch (error) {
        return null;
      }
    });
  }

  function savePending(pending) {
    return storageSet(JSON.stringify(pending));
  }

  function newPending(query, source) {
    return { query: query, source: source || "", at: Date.now(), stage: "search", retried: false, authTried: false };
  }

  /* -------------------------------- Outils -------------------------------- */

  function normalize(text) {
    return String(text || "")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/œ/gi, "oe")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  /** Mots du titre pour la recherche Europresse (sans ponctuation ni opérateurs). */
  function titleKeywords(title) {
    return String(title)
      .replace(/œ/g, "oe")
      .replace(/Œ/g, "Oe")
      .split(/[^\p{L}\p{M}\p{Nd}]+/u)
      .filter(function (word) {
        return word && !STOPWORDS[word.toLowerCase()];
      })
      .join(" ");
  }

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

  function submitForm(field) {
    var form = field.form;
    if (!form) return false;
    form.submit();
    return true;
  }

  /* ------------------------------ Presse BnF ------------------------------ */

  function onApp() {
    // Signale à l'application que le script est installé. Au démarrage, React
    // réinitialise les attributs de <html> : la marque est reposée si elle disparaît.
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
        if (query) savePending(newPending(query, link.getAttribute("data-europresse-source")));
      },
      true,
    );
  }

  /* ------------------------------ Europresse ------------------------------ */

  /** Lit le titre transmis dans le fragment de l'adresse, puis efface le fragment. */
  function readHandoff() {
    var hash = location.hash ? location.hash.slice(1) : "";
    if (hash.indexOf(QUERY_PARAM + "=") === -1) return null;
    var params = new URLSearchParams(hash);
    var query = params.get(QUERY_PARAM);
    try {
      history.replaceState(history.state, "", location.pathname + location.search);
    } catch (error) {
      /* sans importance */
    }
    return query ? newPending(query, params.get(SOURCE_PARAM)) : null;
  }

  function hideHighlights() {
    var style = document.createElement("style");
    style.textContent = "mark{background:none!important;color:inherit!important;font-weight:inherit!important}";
    (document.head || document.documentElement).appendChild(style);
  }

  function runSearch(pending, path) {
    var fieldId = path.indexOf("/search/result") === 0 ? "NativeQuery" : "Keywords";
    return waitFor(function () {
      return document.getElementById(fieldId) || document.getElementById("Keywords") || document.getElementById("NativeQuery");
    }).then(function (field) {
      if (!field || !field.form) return storageDelete(); // page inattendue : on laisse la main
      field.value = "TIT_HEAD=" + titleKeywords(pending.query);
      var range = document.getElementById("DateFilter_DateRange");
      if (range) range.value = "9"; // toutes les archives
      pending.stage = "results";
      return savePending(pending).then(function () {
        submitForm(field);
      });
    });
  }

  /** Texte d'un élément, morceaux séparés par des espaces (« titre » + « journal »). */
  function textOf(element) {
    var parts = [];
    var walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) parts.push(walker.currentNode.nodeValue);
    return parts.join(" ");
  }

  /** Conteneur d'un résultat : le plus grand ancêtre qui ne contient que ce lien. */
  function resultItem(link) {
    var element = link;
    while (element.parentElement && element.parentElement.querySelectorAll("a.docList-links").length === 1) {
      element = element.parentElement;
    }
    return element;
  }

  /** Parmi plusieurs résultats, retient celui du bon journal et du bon titre, s'il se distingue. */
  function pickResult(links, pending) {
    var source = normalize(pending.source);
    var title = normalize(pending.query);
    var best = null;
    var bestScore = 0;
    var tie = false;
    links.forEach(function (link) {
      var itemText = normalize(textOf(resultItem(link)));
      var linkText = normalize(textOf(link));
      var score = 0;
      if (source && (" " + itemText + " ").indexOf(" " + source + " ") !== -1) score += 2;
      if (linkText === title) score += 3;
      else if (title && linkText.indexOf(title) !== -1) score += 1;
      if (score > bestScore) {
        best = link;
        bestScore = score;
        tie = false;
      } else if (score === bestScore) {
        tie = true;
      }
    });
    return bestScore >= 2 && !tie ? best : null;
  }

  function handleResults(pending) {
    return waitFor(function () {
      var count = document.querySelector(".resultOperations-count");
      if (count && /\d/.test(count.textContent)) return count;
      return document.querySelector("a.docList-links");
    }).then(function (marker) {
      var links = Array.prototype.slice.call(document.querySelectorAll("a.docList-links"));
      var countElement = document.querySelector(".resultOperations-count");
      var count = countElement && /\d/.test(countElement.textContent)
        ? parseInt(countElement.textContent.replace(/\D/g, ""), 10)
        : links.length;

      if (!marker || count === 0) {
        // Aucun résultat dans les titres : une seconde recherche dans le texte.
        var native = document.getElementById("NativeQuery");
        if (!pending.retried && native && native.form) {
          pending.retried = true;
          native.value = "TEXT=" + titleKeywords(pending.query);
          return savePending(pending).then(function () {
            var button = document.getElementById("btnSearch");
            if (button) button.click();
            else submitForm(native);
          });
        }
        return storageDelete();
      }

      return waitFor(function () {
        var found = document.querySelectorAll("a.docList-links");
        return found.length ? found : null;
      }).then(function (found) {
        var list = found ? Array.prototype.slice.call(found) : [];
        var target = list.length === 1 || count === 1 ? list[0] : pickResult(list, pending);
        return storageDelete().then(function () {
          if (target) target.click();
        });
      });
    });
  }

  function onEuropresse(isProxyLogin) {
    if (!isProxyLogin) hideHighlights();
    var fromHash = readHandoff();
    var ready = fromHash ? savePending(fromHash).then(function () { return fromHash; }) : loadPending();

    return ready.then(function (pending) {
      // Page de connexion du proxy BnF : la demande est notée, on attend la connexion.
      if (!pending || isProxyLogin) return;

      var path = location.pathname.toLowerCase();
      var search = location.search;

      // Session Europresse expirée ou absente : passage par l'entrée officielle de la BnF.
      if (/ErrorCode=4000112/i.test(search) || path.indexOf("/login") === 0) {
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
      if (pending.stage === "search" && (onResults || SEARCH_PAGES.some(function (p) { return path.indexOf(p) === 0; }))) {
        return runSearch(pending, path);
      }
      if (pending.stage === "results" && onResults) {
        return handleResults(pending);
      }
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
