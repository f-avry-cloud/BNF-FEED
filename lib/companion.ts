"use client";

import { useSyncExternalStore } from "react";

/**
 * Script compagnon facultatif (`public/presse-bnf-europresse.user.js`), installé
 * dans le navigateur avec Userscripts (Safari, iPhone) ou Tampermonkey
 * (Chrome, ordinateur). Il signale sa présence par un attribut sur <html>.
 */
export const COMPANION_ATTRIBUTE = "data-presse-bnf-compagnon";
export const COMPANION_SCRIPT_PATH = "/presse-bnf-europresse.user.js";
/** Version publiée du script (à garder égale à `@version` dans le script). */
export const COMPANION_LATEST_VERSION = "1.7.1";

/** Première version du script qui ouvre l'article après la page « licence » (Mediapart). */
export const COMPANION_LICENCE_VERSION = "1.7.0";

/** Compare deux numéros de version (« 1.6.0 ») : négatif si `a` est antérieure. */
function compareVersions(a: string, b: string): number {
  const left = a.split(".").map((part) => Number.parseInt(part, 10) || 0);
  const right = b.split(".").map((part) => Number.parseInt(part, 10) || 0);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/** Le script installé est-il antérieur à la version publiée ? */
export function isCompanionOutdated(version: string | null): boolean {
  return version !== null && compareVersions(version, COMPANION_LATEST_VERSION) < 0;
}

/** Le script installé est-il au moins de cette version ? */
export function companionAtLeast(version: string | null, minimum: string): boolean {
  return version !== null && compareVersions(version, minimum) >= 0;
}

/** Version du script compagnon détecté, ou `null`. */
export function getCompanionVersion(): string | null {
  if (typeof document === "undefined") return null;
  return document.documentElement.getAttribute(COMPANION_ATTRIBUTE);
}

function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: [COMPANION_ATTRIBUTE] });
  return () => observer.disconnect();
}

export function useCompanionVersion(): string | null {
  return useSyncExternalStore(subscribe, getCompanionVersion, () => null);
}
