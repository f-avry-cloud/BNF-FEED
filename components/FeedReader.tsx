"use client";

import { ChevronDown, CircleArrowUp, Clock, Newspaper, Settings2, TriangleAlert, WifiOff } from "lucide-react";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { getArticlesAge, refreshArticles, useArticlesState } from "@/lib/articles-store";
import type { ArticleAction } from "@/lib/bnf-resolver";
import { copyText } from "@/lib/clipboard";
import {
  COMPANION_LATEST_VERSION,
  COMPANION_LICENCE_VERSION,
  companionAtLeast,
  getCompanionVersion,
  isCompanionOutdated,
  useCompanionVersion,
} from "@/lib/companion";
import { isTooRecentForEuropresse } from "@/lib/config";
import { setArticleRead, toggleFavorite, useConfig } from "@/lib/config-store";
import { formatHeaderDate, formatRelativeTime, plural } from "@/lib/format";
import { normalizeForSearch } from "@/lib/text";
import type { Article } from "@/lib/types";
import { useNow } from "@/lib/use-now";

import { ArticleCard, ArticleCardSkeleton } from "./ArticleCard";
import { SettingsPanel } from "./SettingsPanel";
import { Toast, useToast } from "./Toast";
import { TopBar, type SourceChip, type StatusFilter } from "./TopBar";

const PAGE_SIZE = 40;
/** Au retour sur l'application, actualisation si les articles ont plus de 10 minutes. */
const STALE_AFTER_MS = 10 * 60 * 1000;
const EMPTY_IDS: string[] = [];

export function FeedReader() {
  const config = useConfig();
  const articlesState = useArticlesState();
  const now = useNow();
  const hydrated = config !== null;

  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [sourceId, setSourceId] = useState("all");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const { toast, showToast, dismissToast } = useToast();

  /* ------------------------------ Flux actifs ------------------------------ */

  const feeds = config?.feeds;
  const enabledFeeds = useMemo(() => (feeds ?? []).filter((feed) => feed.enabled), [feeds]);
  const urlsKey = enabledFeeds.map((feed) => feed.url).join("\n");

  // Récupération initiale, puis à chaque modification de la liste des flux actifs.
  useEffect(() => {
    if (!hydrated) return;
    void refreshArticles(urlsKey ? urlsKey.split("\n") : []);
  }, [hydrated, urlsKey]);

  // Retour au premier plan (PWA rouverte) ou retour du réseau : actualisation si nécessaire.
  useEffect(() => {
    if (!hydrated) return;
    const urls = urlsKey ? urlsKey.split("\n") : [];
    const refreshIfStale = () => {
      if (document.visibilityState === "visible" && getArticlesAge() > STALE_AFTER_MS) {
        void refreshArticles(urls);
      }
    };
    const onOnline = () => void refreshArticles(urls);
    document.addEventListener("visibilitychange", refreshIfStale);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", refreshIfStale);
      window.removeEventListener("online", onOnline);
    };
  }, [hydrated, urlsKey]);

  // Raccourci clavier « / » pour la recherche.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.closest("input, textarea, select, [contenteditable='true']");
      if (event.key === "/" && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  /* -------------------------------- Articles ------------------------------- */

  const allArticles = useMemo<Article[]>(() => {
    const byUrl = new Map(enabledFeeds.map((feed) => [feed.url, feed]));
    return articlesState.items.flatMap((item) => {
      const feed = byUrl.get(item.feedUrl);
      return feed
        ? [{ ...item, feedId: feed.id, source: feed.name, category: feed.category, accessType: feed.accessType }]
        : [];
    });
  }, [articlesState.items, enabledFeeds]);

  // Articles Europresse trop récents pour y être déjà (délai choisi dans les réglages).
  const delayHours = config?.europresseDelayHours ?? 0;
  const articles = useMemo(
    () =>
      delayHours ? allArticles.filter((article) => !isTooRecentForEuropresse(article, delayHours, now)) : allArticles,
    [allArticles, delayHours, now],
  );
  const hiddenRecent = allArticles.length - articles.length;
  const companionVersion = useCompanionVersion();
  const companionOutdated = isCompanionOutdated(companionVersion);
  const chainLicence = companionAtLeast(companionVersion, COMPANION_LICENCE_VERSION);

  const readArticles = config?.readArticles;
  const favorites = config?.favorites;

  const favoritesList = useMemo<Article[]>(() => {
    if (!favorites) return [];
    const current = new Map(articles.map((article) => [article.id, article]));
    return Object.values(favorites)
      .map((saved) => current.get(saved.id) ?? saved)
      .sort((a, b) => (Date.parse(b.publishedAt ?? "") || 0) - (Date.parse(a.publishedAt ?? "") || 0));
  }, [favorites, articles]);

  const unreadIds = useMemo(
    () => (readArticles ? articles.filter((a) => !(a.id in readArticles)).map((a) => a.id) : EMPTY_IDS),
    [articles, readArticles],
  );

  const sources = useMemo<SourceChip[]>(() => {
    const unreadBySource = new Map<string, number>();
    if (readArticles) {
      for (const article of articles) {
        if (!(article.id in readArticles)) {
          unreadBySource.set(article.feedId, (unreadBySource.get(article.feedId) ?? 0) + 1);
        }
      }
    }
    return enabledFeeds.map((feed) => ({ id: feed.id, name: feed.name, unread: unreadBySource.get(feed.id) ?? 0 }));
  }, [articles, enabledFeeds, readArticles]);

  // Un journal désactivé entre-temps ne doit pas rester sélectionné.
  const activeSource = sourceId === "all" || sources.some((s) => s.id === sourceId) ? sourceId : "all";

  const visibleArticles = useMemo(() => {
    let list = status === "favorites" ? favoritesList : articles;
    if (activeSource !== "all") list = list.filter((article) => article.feedId === activeSource);
    if (status === "unread" && readArticles) list = list.filter((article) => !(article.id in readArticles));
    const tokens = normalizeForSearch(deferredQuery).split(/\s+/).filter(Boolean);
    if (tokens.length > 0) {
      list = list.filter((article) => {
        const haystack = normalizeForSearch(`${article.title} ${article.description} ${article.source}`);
        return tokens.every((token) => haystack.includes(token));
      });
    }
    return list;
  }, [status, favoritesList, articles, activeSource, readArticles, deferredQuery]);

  /* ------------------------------- Pagination ------------------------------ */

  const filterKey = `${status}|${activeSource}|${deferredQuery}`;
  const [paging, setPaging] = useState({ key: filterKey, count: PAGE_SIZE });
  const shownCount = paging.key === filterKey ? paging.count : PAGE_SIZE;
  const shownArticles = visibleArticles.slice(0, shownCount);
  const hasMore = visibleArticles.length > shownCount;

  const loadMore = useCallback(() => {
    setPaging({ key: filterKey, count: shownCount + PAGE_SIZE });
  }, [filterKey, shownCount]);

  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore();
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loadMore]);

  /* -------------------------------- Actions -------------------------------- */

  const handleOpen = useCallback(
    (article: Article, action: ArticleAction) => {
      if (action.mode === "europresse") {
        // La copie doit être déclenchée pendant le clic (activation utilisateur).
        // Elle sert aussi de solution de repli quand le script compagnon est installé.
        const automatic = getCompanionVersion() !== null;
        void copyText(action.searchQuery).then((copied) => {
          if (automatic) {
            showToast("Recherche de l'article dans Europresse…");
          } else if (copied) {
            showToast("Titre copié : collez-le dans la recherche Europresse");
          } else {
            showToast(`Copie impossible. Recherchez dans Europresse : « ${action.searchQuery} »`, {
              tone: "info",
              duration: 8000,
            });
          }
        });
      }
      if (action.mode === "direct" && action.licenceUrl) {
        if (companionAtLeast(getCompanionVersion(), COMPANION_LICENCE_VERSION)) {
          showToast("Passage par l'entrée Mediapart de la BnF, puis ouverture de l'article…");
        } else {
          showToast("Article réservé aux abonnés ? Activez l'accès Mediapart dans les réglages (Portail BnF).", {
            tone: "info",
            duration: 8000,
          });
        }
      }
      setArticleRead(article.id, true);
    },
    [showToast],
  );

  const handleOpenOriginal = useCallback((article: Article) => setArticleRead(article.id, true), []);

  const handleToggleRead = useCallback(
    (article: Article) => {
      setArticleRead(article.id, !(readArticles && article.id in readArticles));
    },
    [readArticles],
  );

  const handleToggleFavorite = useCallback((article: Article) => toggleFavorite(article), []);

  const handleRefresh = useCallback(() => {
    void refreshArticles(urlsKey ? urlsKey.split("\n") : [], { force: true });
  }, [urlsKey]);

  /* --------------------------------- Rendu --------------------------------- */

  const loading = articlesState.status === "loading";
  const feedErrors = articlesState.errors
    .map((error) => ({ ...error, feed: enabledFeeds.find((feed) => feed.url === error.url) }))
    .filter((error) => error.feed);

  const subtitle = !hydrated
    ? ""
    : [
        formatHeaderDate(now),
        loading
          ? "actualisation…"
          : articlesState.fetchedAt
            ? `mis à jour ${formatRelativeTime(articlesState.fetchedAt, now)}`
            : null,
      ]
        .filter(Boolean)
        .join(" · ");

  return (
    <>
      <TopBar
        searchRef={searchRef}
        query={query}
        onQueryChange={setQuery}
        status={status}
        onStatusChange={setStatus}
        unreadCount={unreadIds.length}
        favoritesCount={favoritesList.length}
        sources={sources}
        selectedSource={activeSource}
        onSourceChange={setSourceId}
        loading={loading}
        onRefresh={handleRefresh}
        onOpenSettings={() => setSettingsOpen(true)}
        subtitle={subtitle}
      />

      <main className="mx-auto max-w-3xl px-4 pr-[max(1rem,env(safe-area-inset-right))] pb-28 pl-[max(1rem,env(safe-area-inset-left))]">
        {articlesState.error && (
          <div role="alert" className="mt-4 flex items-start gap-2.5 rounded-md border border-line bg-surface px-3.5 py-3 text-sm">
            <WifiOff className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
            <p>{articlesState.error}</p>
          </div>
        )}

        {feedErrors.length > 0 && !loading && (
          <details className="group mt-4 rounded-md border border-line bg-surface px-3.5 py-2.5 text-sm">
            <summary className="flex cursor-pointer list-none items-center gap-2 text-muted [&::-webkit-details-marker]:hidden">
              <TriangleAlert className="size-4 shrink-0 text-accent" aria-hidden="true" />
              <span className="flex-1">
                {feedErrors.length === 1
                  ? `${feedErrors[0].feed?.name} est momentanément indisponible.`
                  : `${plural(feedErrors.length, "journal momentanément indisponible", "journaux momentanément indisponibles")}.`}
              </span>
              <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
            </summary>
            <ul className="mt-2 space-y-1 pl-6 text-xs text-muted">
              {feedErrors.map((error) => (
                <li key={error.url}>
                  <span className="font-medium text-ink">{error.feed?.name}</span> — {error.message}
                </li>
              ))}
              <li className="pt-1">Les articles déjà reçus de ces journaux restent affichés.</li>
            </ul>
          </details>
        )}

        {companionOutdated && (
          <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-muted" role="status">
            <CircleArrowUp className="mt-px size-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span>
              Nouvelle version du script compagnon ({COMPANION_LATEST_VERSION}) : accès Mediapart par l&apos;entrée de
              la BnF, menu «&nbsp;Presse BnF&nbsp;» (retour au fil, reconnexion).{" "}
              <button type="button" onClick={() => setSettingsOpen(true)} className="underline underline-offset-2 hover:text-ink">
                Mettre à jour
              </button>
            </span>
          </p>
        )}

        {hiddenRecent > 0 && status !== "favorites" && (
          <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-muted">
            <Clock className="mt-px size-3.5 shrink-0" aria-hidden="true" />
            <span>
              {hiddenRecent > 1
                ? `${plural(hiddenRecent, "article")} de moins de ${delayHours} h masqués`
                : `1 article de moins de ${delayHours} h masqué`}{" "}
              (souvent pas encore dans Europresse).{" "}
              <button type="button" onClick={() => setSettingsOpen(true)} className="underline underline-offset-2 hover:text-ink">
                Modifier
              </button>
            </span>
          </p>
        )}

        {!hydrated || (allArticles.length === 0 && (loading || articlesState.status === "idle") && enabledFeeds.length > 0) ? (
          <div className="divide-y divide-line" aria-busy="true" aria-label="Chargement des articles">
            {Array.from({ length: 6 }, (_, index) => (
              <ArticleCardSkeleton key={index} />
            ))}
          </div>
        ) : enabledFeeds.length === 0 ? (
          <EmptyState
            title="Aucun journal activé"
            text="Choisissez les titres à suivre dans les réglages."
            action={
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-ink px-3.5 text-sm font-medium text-paper"
              >
                <Settings2 className="size-4" aria-hidden="true" />
                Ouvrir les réglages
              </button>
            }
          />
        ) : visibleArticles.length === 0 ? (
          <EmptyState {...emptyCopy(status, deferredQuery)} />
        ) : (
          <>
            <ul className="divide-y divide-line">
              {shownArticles.map((article) => (
                <li key={article.id}>
                  <ArticleCard
                    article={article}
                    isRead={Boolean(readArticles && article.id in readArticles)}
                    isFavorite={Boolean(favorites?.[article.id])}
                    now={now}
                    europresseUrl={config.europresseUrl}
                    ezproxyPrefix={config.ezproxyPrefix}
                    onOpen={handleOpen}
                    onOpenOriginal={handleOpenOriginal}
                    onToggleRead={handleToggleRead}
                    onToggleFavorite={handleToggleFavorite}
                    chainLicence={chainLicence}
                  />
                </li>
              ))}
            </ul>
            {hasMore && (
              <div ref={sentinelRef} className="flex justify-center border-t border-line py-6">
                <button
                  type="button"
                  onClick={loadMore}
                  className="inline-flex h-9 items-center rounded-md border border-line bg-surface px-4 text-sm font-medium hover:border-ink/40"
                >
                  Afficher plus d&apos;articles
                </button>
              </div>
            )}
            <p className="border-t border-line pt-6 text-center text-xs leading-relaxed text-muted">
              {plural(visibleArticles.length, "article")}. Les articles s&apos;ouvrent via le proxy de la BnF
              (bnf.idm.oclc.org) avec votre session de lecteur.
            </p>
          </>
        )}
      </main>

      {config && (
        <SettingsPanel
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          config={config}
          unreadIds={unreadIds}
          onNotify={showToast}
        />
      )}

      <Toast toast={toast} onDismiss={dismissToast} />
    </>
  );
}

function emptyCopy(status: StatusFilter, query: string): { title: string; text: string } {
  if (query.trim()) {
    return { title: "Aucun résultat", text: `Aucun article ne correspond à « ${query.trim()} ».` };
  }
  if (status === "unread") {
    return { title: "Tout est lu", text: "Aucun article non lu pour le moment." };
  }
  if (status === "favorites") {
    return {
      title: "Aucun favori",
      text: "Utilisez l'étoile d'un article pour le retrouver ici, même après sa disparition des flux.",
    };
  }
  return { title: "Aucun article", text: "Les flux sélectionnés n'ont renvoyé aucun article." };
}

function EmptyState({ title, text, action }: { title: string; text: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-20 text-center">
      <Newspaper className="size-8 text-muted" aria-hidden="true" />
      <h2 className="mt-4 font-serif text-xl font-semibold">{title}</h2>
      <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted">{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}
