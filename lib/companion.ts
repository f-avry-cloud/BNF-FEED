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
export const COMPANION_LATEST_VERSION = "1.5.0";

/** Le script installé est-il antérieur à la version publiée ? */
export function isCompanionOutdated(version: string | null): boolean {
  if (!version) return false;
  const installed = version.split(".").map((part) => Number.parseInt(part, 10) || 0);
  const latest = COMPANION_LATEST_VERSION.split(".").map((part) => Number.parseInt(part, 10) || 0);
  for (let index = 0; index < Math.max(installed.length, latest.length); index += 1) {
    const difference = (installed[index] ?? 0) - (latest[index] ?? 0);
    if (difference !== 0) return difference < 0;
  }
  return false;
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
