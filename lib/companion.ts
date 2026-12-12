"use client";

import { useSyncExternalStore } from "react";

/**
 * Script compagnon facultatif (`public/presse-bnf-europresse.user.js`), installé
 * dans le navigateur avec Userscripts (Safari, iPhone) ou Tampermonkey
 * (Chrome, ordinateur). Il signale sa présence par un attribut sur <html>.
 */
export const COMPANION_ATTRIBUTE = "data-presse-bnf-compagnon";
export const COMPANION_SCRIPT_PATH = "/presse-bnf-europresse.user.js";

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
