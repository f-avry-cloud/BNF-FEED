"use client";

import { useSyncExternalStore } from "react";

import {
  CONFIG_STORAGE_KEY,
  createDefaultConfig,
  createFeedId,
  sanitizeConfig,
  type AppConfig,
  type EuropresseDelay,
} from "./config";
import { getDefaultFeeds } from "./default-feeds";
import type { Article, FeedSource } from "./types";

/**
 * Magasin externe (compatible `useSyncExternalStore`) pour la configuration
 * utilisateur persistée dans le `localStorage`, synchronisée entre onglets.
 */

let current: AppConfig | null = null;
const listeners = new Set<() => void>();

function load(): AppConfig {
  try {
    const raw = window.localStorage.getItem(CONFIG_STORAGE_KEY);
    if (raw) return sanitizeConfig(JSON.parse(raw));
  } catch {
    // Stockage indisponible (navigation privée) ou contenu corrompu.
  }
  return createDefaultConfig();
}

function persist(config: AppConfig): void {
  try {
    window.localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch (error) {
    console.warn("[presse-bnf] Impossible d'enregistrer la configuration", error);
  }
}

function emit(): void {
  for (const listener of listeners) listener();
}

function onStorage(event: StorageEvent): void {
  if (event.key === CONFIG_STORAGE_KEY || event.key === null) {
    current = null;
    emit();
  }
}

export function getConfig(): AppConfig {
  if (!current) current = load();
  return current;
}

function getServerConfig(): AppConfig | null {
  return null;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

export function updateConfig(updater: (config: AppConfig) => AppConfig): void {
  const previous = getConfig();
  const next = updater(previous);
  if (next === previous) return;
  current = next;
  persist(next);
  emit();
}

/** Configuration courante, ou `null` pendant le rendu serveur et l'hydratation. */
export function useConfig(): AppConfig | null {
  return useSyncExternalStore(subscribe, getConfig, getServerConfig);
}

/* -------------------------------------------------------------------------- */
/*                                  Actions                                   */
/* -------------------------------------------------------------------------- */

export function setArticleRead(id: string, read: boolean): void {
  updateConfig((config) => {
    const isRead = id in config.readArticles;
    if (isRead === read) return config;
    const readArticles = { ...config.readArticles };
    if (read) readArticles[id] = Date.now();
    else delete readArticles[id];
    return { ...config, readArticles };
  });
}

export function markArticlesRead(ids: string[]): void {
  updateConfig((config) => {
    const now = Date.now();
    const readArticles = { ...config.readArticles };
    let changed = false;
    for (const id of ids) {
      if (!(id in readArticles)) {
        readArticles[id] = now;
        changed = true;
      }
    }
    return changed ? { ...config, readArticles } : config;
  });
}

export function clearReadHistory(): void {
  updateConfig((config) => ({ ...config, readArticles: {} }));
}

export function toggleFavorite(article: Article): void {
  updateConfig((config) => {
    const favorites = { ...config.favorites };
    if (favorites[article.id]) delete favorites[article.id];
    else favorites[article.id] = article;
    return { ...config, favorites };
  });
}

export function updateFeed(id: string, patch: Partial<Omit<FeedSource, "id">>): void {
  updateConfig((config) => ({
    ...config,
    feeds: config.feeds.map((feed) => (feed.id === id ? { ...feed, ...patch } : feed)),
  }));
}

export function setAllFeedsEnabled(enabled: boolean): void {
  updateConfig((config) => ({
    ...config,
    feeds: config.feeds.map((feed) => ({ ...feed, enabled })),
  }));
}

export type AddFeedResult = { ok: true; feed: FeedSource } | { ok: false; error: string };

export function addFeed(input: Omit<FeedSource, "id" | "enabled" | "custom">): AddFeedResult {
  const config = getConfig();
  const url = input.url.trim();
  if (config.feeds.some((feed) => feed.url === url)) {
    return { ok: false, error: "Ce flux figure déjà dans la liste." };
  }
  const feed: FeedSource = {
    ...input,
    name: input.name.trim(),
    url,
    id: createFeedId(input.name, url),
    enabled: true,
    custom: true,
  };
  updateConfig((previous) => ({ ...previous, feeds: [...previous.feeds, feed] }));
  return { ok: true, feed };
}

export function removeFeed(id: string): void {
  updateConfig((config) => ({
    ...config,
    feeds: config.feeds.filter((feed) => !(feed.id === id && feed.custom)),
  }));
}

/** Rétablit les journaux par défaut (activés, mode d'accès d'origine) sans toucher aux flux ajoutés. */
export function restoreDefaultFeeds(): void {
  updateConfig((config) => {
    const defaults = getDefaultFeeds();
    const custom = config.feeds.filter((feed) => feed.custom);
    return { ...config, feeds: [...defaults, ...custom] };
  });
}

export function updatePortal(patch: Partial<Pick<AppConfig, "europresseUrl" | "ezproxyPrefix">>): void {
  updateConfig((config) => ({ ...config, ...patch }));
}

export function setEuropresseDelay(hours: EuropresseDelay): void {
  updateConfig((config) => ({ ...config, europresseDelayHours: hours }));
}

export function replaceConfig(config: AppConfig): void {
  updateConfig(() => config);
}
