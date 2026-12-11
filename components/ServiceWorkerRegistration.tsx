"use client";

import { useEffect } from "react";

/**
 * Enregistre le Service Worker (`public/sw.js`) en production, condition
 * nécessaire à l'installation de la PWA sur Chrome et Safari.
 */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

    const register = () => {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/", updateViaCache: "none" })
        .catch((error: unknown) => {
          console.warn("[presse-bnf] Échec de l'enregistrement du Service Worker", error);
        });
    };

    if (document.readyState === "complete") {
      register();
      return;
    }
    window.addEventListener("load", register, { once: true });
    return () => window.removeEventListener("load", register);
  }, []);

  return null;
}
