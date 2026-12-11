"use client";

import { RefreshCw, Search, Settings2, X } from "lucide-react";
import type { Ref } from "react";

export type StatusFilter = "all" | "unread" | "favorites";

export interface SourceChip {
  id: string;
  name: string;
  unread: number;
}

interface TopBarProps {
  searchRef?: Ref<HTMLInputElement>;
  query: string;
  onQueryChange: (value: string) => void;
  status: StatusFilter;
  onStatusChange: (value: StatusFilter) => void;
  unreadCount: number;
  favoritesCount: number;
  sources: SourceChip[];
  selectedSource: string;
  onSourceChange: (id: string) => void;
  loading: boolean;
  onRefresh: () => void;
  onOpenSettings: () => void;
  subtitle: string;
}

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "Tous" },
  { value: "unread", label: "Non lus" },
  { value: "favorites", label: "Favoris" },
];

export function TopBar({
  searchRef,
  query,
  onQueryChange,
  status,
  onStatusChange,
  unreadCount,
  favoritesCount,
  sources,
  selectedSource,
  onSourceChange,
  loading,
  onRefresh,
  onOpenSettings,
  subtitle,
}: TopBarProps) {
  const counts: Record<StatusFilter, number | null> = {
    all: null,
    unread: unreadCount,
    favorites: favoritesCount,
  };

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-paper/90 pt-[env(safe-area-inset-top)] backdrop-blur-md supports-[backdrop-filter]:bg-paper/80">
      <div className="mx-auto max-w-3xl px-4 pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))]">
        <div className="flex items-center justify-between gap-3 pt-3 pb-2.5">
          <div className="min-w-0">
            <h1 className="font-serif text-[1.65rem] leading-none font-semibold tracking-tight">Presse BnF</h1>
            <p className="mt-1 h-4 truncate text-xs text-muted" aria-live="polite">
              {subtitle}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              aria-label="Actualiser les flux"
              title="Actualiser les flux"
              className="grid size-10 place-items-center rounded-md text-ink transition-colors hover:bg-ink/5 disabled:cursor-progress disabled:opacity-60"
            >
              <RefreshCw className={`size-5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label="Réglages"
              title="Réglages"
              className="grid size-10 place-items-center rounded-md text-ink transition-colors hover:bg-ink/5"
            >
              <Settings2 className="size-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2 pb-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              ref={searchRef}
              type="search"
              inputMode="search"
              enterKeyHint="search"
              autoComplete="off"
              spellCheck={false}
              value={query}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Rechercher un titre, un journal…"
              aria-label="Rechercher dans les articles"
              className="h-10 w-full rounded-md border border-line bg-surface pr-9 pl-9 text-base text-ink placeholder:text-muted focus:border-ink/40 focus:outline-none sm:text-sm [&::-webkit-search-cancel-button]:appearance-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => onQueryChange("")}
                aria-label="Effacer la recherche"
                className="absolute top-1/2 right-1.5 grid size-7 -translate-y-1/2 place-items-center rounded text-muted hover:text-ink"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="Filtrer par statut"
            className="grid h-10 shrink-0 grid-cols-3 rounded-md border border-line bg-surface p-0.5 text-sm"
          >
            {STATUS_OPTIONS.map((option) => {
              const active = status === option.value;
              const count = counts[option.value];
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onStatusChange(option.value)}
                  className={`flex items-center justify-center gap-1.5 rounded-[5px] px-3 font-medium whitespace-nowrap transition-colors ${
                    active ? "bg-ink text-paper" : "text-muted hover:text-ink"
                  }`}
                >
                  {option.label}
                  {count !== null && count > 0 && (
                    <span className={`text-xs tabular-nums ${active ? "text-paper/75" : "text-muted"}`}>
                      {count > 999 ? "999+" : count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <nav aria-label="Journaux" className="no-scrollbar mx-auto max-w-3xl overflow-x-auto">
        <ul className="flex w-max gap-2 px-4 pb-3">
          {[{ id: "all", name: "Tous les journaux", unread: 0 }, ...sources].map((source) => {
            const active = selectedSource === source.id;
            return (
              <li key={source.id}>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSourceChange(source.id)}
                  className={`flex h-8 items-center gap-1.5 rounded-full border px-3 text-[0.82rem] whitespace-nowrap transition-colors ${
                    active
                      ? "border-ink bg-ink text-paper"
                      : "border-line bg-surface text-ink/85 hover:border-ink/40"
                  }`}
                >
                  {source.name}
                  {source.unread > 0 && (
                    <span className={`text-[0.7rem] tabular-nums ${active ? "text-paper/70" : "text-muted"}`}>
                      {source.unread}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </header>
  );
}
