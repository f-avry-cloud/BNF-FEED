"use client";

import { useSyncExternalStore } from "react";

import type { FeedError, FeedItem, FeedsRequestBody, FeedsResponseBody } from "./types";

/**
 * Magasin externe des articles récupérés via `POST /api/feeds`.
 *
 * Les derniers articles reçus sont conservés dans le `localStorage` afin que
 * l'application (installée en PWA) affiche immédiatement du contenu au
 * démarrage, avant même la fin de l'actualisation.
 */

const ARTICLES_CACHE_KEY = "presse-bnf:articles";
const MAX_CACHED_ITEMS = 400;
const REQUEST_TIMEOUT_MS = 25_000;

export type ArticlesStatus = "idle" | "loading" | "ready" | "error";

export interface ArticlesState {
  items: FeedItem[];
  errors: FeedError[];
  status: ArticlesStatus;
  /** Date (ISO) de la dernière récupération réussie. */
  fetchedAt: string | null;
  /** Erreur globale (réseau, serveur), distincte des erreurs par flux. */
  error: string | null;
}

const SERVER_STATE: ArticlesState = {
  items: [],
  errors: [],
  status: "idle",
  fetchedAt: null,
  error: null,
};

class ServerError extends Error {}

let state: ArticlesState | null = null;
let controller: AbortController | null = null;
const listeners = new Set<() => void>();

function readCache(): ArticlesState {
  try {
    const raw = window.localStorage.getItem(ARTICLES_CACHE_KEY);
    if (raw) {
      const data = JSON.parse(raw) as Partial<FeedsResponseBody>;
      if (Array.isArray(data.items)) {
        return {
          ...SERVER_STATE,
          items: data.items,
          fetchedAt: typeof data.fetchedAt === "string" ? data.fetchedAt : null,
        };
      }
    }
  } catch {
    // Cache absent ou illisible : on repart de zéro.
  }
  return SERVER_STATE;
}

function writeCache(items: FeedItem[], fetchedAt: string): void {
  try {
    window.localStorage.setItem(
      ARTICLES_CACHE_KEY,
      JSON.stringify({ items: items.slice(0, MAX_CACHED_ITEMS), fetchedAt }),
    );
  } catch {
    // Quota dépassé : le cache n'est qu'une optimisation.
  }
}

function getState(): ArticlesState {
  if (!state) state = readCache();
  return state;
}

function getServerState(): ArticlesState {
  return SERVER_STATE;
}

function setState(patch: Partial<ArticlesState>): void {
  state = { ...getState(), ...patch };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useArticlesState(): ArticlesState {
  return useSyncExternalStore(subscribe, getState, getServerState);
}

/** Âge (ms) de la dernière récupération réussie, ou `Infinity`. */
export function getArticlesAge(): number {
  const fetchedAt = getState().fetchedAt;
  return fetchedAt ? Date.now() - Date.parse(fetchedAt) : Number.POSITIVE_INFINITY;
}

function publishedTime(item: FeedItem): number {
  return item.publishedAt ? Date.parse(item.publishedAt) : 0;
}

/**
 * Un flux qui échoue ponctuellement (refus passager d'un journal, délai
 * dépassé) ne doit pas faire disparaître ses articles : on garde ceux déjà
 * reçus pour ce flux, mêlés par date aux nouveaux.
 */
function keepItemsOfFailedFeeds(data: FeedsResponseBody, previous: FeedItem[]): FeedItem[] {
  if (data.errors.length === 0 || previous.length === 0) return data.items;
  const failed = new Set(data.errors.map((error) => error.url));
  const ids = new Set(data.items.map((item) => item.id));
  const kept = previous.filter((item) => failed.has(item.feedUrl) && !ids.has(item.id));
  if (kept.length === 0) return data.items;
  return [...data.items, ...kept].sort((a, b) => publishedTime(b) - publishedTime(a));
}

/**
 * Récupère les articles des flux donnés. Une requête en cours est annulée
 * si une nouvelle est lancée (changement de la liste des flux, par exemple).
 */
export async function refreshArticles(urls: string[], options: { force?: boolean } = {}): Promise<void> {
  controller?.abort();
  if (urls.length === 0) {
    controller = null;
    setState({ items: [], errors: [], status: "ready", error: null });
    return;
  }

  const current = new AbortController();
  controller = current;
  const timeout = setTimeout(() => current.abort(), REQUEST_TIMEOUT_MS);
  setState({ status: "loading", error: null });

  try {
    const body: FeedsRequestBody = { urls, force: options.force === true };
    const response = await fetch("/api/feeds", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: current.signal,
    });
    if (!response.ok) {
      throw new ServerError(`le serveur a répondu ${response.status}.`);
    }
    const data = (await response.json()) as FeedsResponseBody;
    if (controller !== current) return;
    const items = keepItemsOfFailedFeeds(data, getState().items);
    writeCache(items, data.fetchedAt);
    setState({
      items,
      errors: data.errors,
      fetchedAt: data.fetchedAt,
      status: "ready",
      error: null,
    });
  } catch (error) {
    if (controller !== current) return;
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    setState({
      status: "error",
      error: offline
        ? "Vous êtes hors ligne : affichage des derniers articles enregistrés."
        : error instanceof ServerError
          ? `Actualisation impossible : ${error.message}`
          : "Actualisation impossible : le serveur ne répond pas.",
    });
  } finally {
    clearTimeout(timeout);
    if (controller === current) controller = null;
  }
}
