"use client";

import { BookOpen, Circle, CircleCheck, ExternalLink, Search, Star } from "lucide-react";
import { memo, useMemo, useState } from "react";

import { resolveArticleAction, type ArticleAction } from "@/lib/bnf-resolver";
import { formatFullDate, formatRelativeTime } from "@/lib/format";
import type { Article } from "@/lib/types";

interface ArticleCardProps {
  article: Article;
  isRead: boolean;
  isFavorite: boolean;
  now: number;
  europresseUrl: string;
  ezproxyPrefix: string;
  onOpen: (article: Article, action: ArticleAction) => void;
  onOpenOriginal: (article: Article) => void;
  onToggleRead: (article: Article) => void;
  onToggleFavorite: (article: Article) => void;
  /** Le script compagnon sait ouvrir l'article après la page « licence » (Mediapart). */
  chainLicence?: boolean;
}

function ArticleCardComponent({
  article,
  isRead,
  isFavorite,
  now,
  europresseUrl,
  ezproxyPrefix,
  onOpen,
  onOpenOriginal,
  onToggleRead,
  onToggleFavorite,
  chainLicence = false,
}: ArticleCardProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const action = useMemo(
    () =>
      resolveArticleAction(
        {
          title: article.title,
          link: article.link,
          accessType: article.accessType,
          source: article.source,
          publishedAt: article.publishedAt,
        },
        { europresseUrl, ezproxyPrefix },
      ),
    [article.title, article.link, article.accessType, article.source, article.publishedAt, europresseUrl, ezproxyPrefix],
  );

  const isDirect = action.mode === "direct";
  // Mediapart : page « licence » de la BnF d'abord, puis l'article (script compagnon).
  const licenceUrl = action.mode === "direct" && chainLicence ? action.licenceUrl : undefined;
  const href = licenceUrl ?? action.targetUrl;
  // Repères lus par le script compagnon (ouverture automatique).
  const handoff =
    action.mode === "europresse"
      ? {
          "data-europresse-query": action.searchQuery,
          "data-europresse-source": action.source,
          "data-europresse-url": article.link,
          "data-europresse-date": article.publishedAt ?? undefined,
        }
      : licenceUrl
        ? { "data-presse-bnf-article": article.link }
        : {};
  const primaryLabel = isDirect ? "Lire via BnF" : "Ouvrir dans Europresse";
  const primaryHint = isDirect
    ? `Lire « ${article.title} » via le proxy de la BnF`
    : `Ouvrir « ${article.title} » dans Europresse`;
  const relative = formatRelativeTime(article.publishedAt, now);
  const showImage = Boolean(article.image) && !imageFailed;

  return (
    <article className="py-5" aria-labelledby={`title-${article.id}`}>
      <div className="flex gap-4">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted">
            {!isRead && (
              <span className="mr-0.5 inline-block size-1.5 shrink-0 rounded-full bg-accent" title="Non lu">
                <span className="sr-only">Non lu · </span>
              </span>
            )}
            <span className="font-semibold uppercase tracking-[0.08em] text-ink/80">{article.source}</span>
            {relative && (
              <>
                <span aria-hidden="true">·</span>
                <time dateTime={article.publishedAt ?? undefined} title={formatFullDate(article.publishedAt)}>
                  {relative}
                </time>
              </>
            )}
            {isDirect && (
              <>
                <span aria-hidden="true">·</span>
                <span>accès direct</span>
              </>
            )}
          </p>

          <h2
            id={`title-${article.id}`}
            className={`mt-1.5 font-serif text-[1.18rem] leading-snug break-words sm:text-[1.3rem] ${
              isRead ? "font-normal text-muted" : "font-semibold text-ink"
            }`}
          >
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onOpen(article, action)}
              {...handoff}
              className="decoration-line decoration-1 underline-offset-4 hover:underline"
            >
              {article.title}
            </a>
          </h2>

          {article.description && (
            <p className="mt-1.5 line-clamp-3 text-[0.93rem] leading-relaxed text-muted">
              {article.description}
            </p>
          )}
        </div>

        {showImage && (
          // Images distantes de domaines arbitraires : <img> natif plutôt que next/image.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={article.image ?? undefined}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
            className={`mt-1 size-20 shrink-0 rounded-sm border border-line object-cover sm:h-24 sm:w-32 ${
              isRead ? "opacity-60" : ""
            }`}
          />
        )}
      </div>

      <div className="mt-3 flex items-center gap-1">
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => onOpen(article, action)}
          {...handoff}
          title={primaryHint}
          className="inline-flex h-9 items-center gap-1.5 rounded-md bg-ink px-3.5 text-sm font-medium text-paper transition-opacity hover:opacity-85 active:opacity-75"
        >
          {isDirect ? (
            <BookOpen className="size-4" aria-hidden="true" />
          ) : (
            <Search className="size-4" aria-hidden="true" />
          )}
          {primaryLabel}
        </a>

        <a
          href={article.link}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => onOpenOriginal(article)}
          title="Ouvrir l'article original sur le site du journal"
          aria-label={`Ouvrir l'article original sur le site de ${article.source}`}
          className="grid size-9 place-items-center rounded-md text-muted transition-colors hover:bg-ink/5 hover:text-ink"
        >
          <ExternalLink className="size-4" aria-hidden="true" />
        </a>

        <span className="flex-1" />

        <button
          type="button"
          onClick={() => onToggleRead(article)}
          aria-pressed={isRead}
          title={isRead ? "Marquer comme non lu" : "Marquer comme lu"}
          aria-label={isRead ? "Marquer comme non lu" : "Marquer comme lu"}
          className="grid size-9 place-items-center rounded-md text-muted transition-colors hover:bg-ink/5 hover:text-ink"
        >
          {isRead ? (
            <CircleCheck className="size-[1.1rem]" aria-hidden="true" />
          ) : (
            <Circle className="size-[1.1rem]" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={() => onToggleFavorite(article)}
          aria-pressed={isFavorite}
          title={isFavorite ? "Retirer des favoris" : "Ajouter aux favoris"}
          aria-label={isFavorite ? "Retirer des favoris" : "Ajouter aux favoris"}
          className={`grid size-9 place-items-center rounded-md transition-colors hover:bg-ink/5 ${
            isFavorite ? "text-accent" : "text-muted hover:text-ink"
          }`}
        >
          <Star className="size-[1.1rem]" fill={isFavorite ? "currentColor" : "none"} aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}

export const ArticleCard = memo(ArticleCardComponent);

export function ArticleCardSkeleton() {
  return (
    <div className="animate-pulse py-5" aria-hidden="true">
      <div className="h-3 w-32 rounded bg-line" />
      <div className="mt-3 h-5 w-11/12 rounded bg-line" />
      <div className="mt-2 h-5 w-2/3 rounded bg-line" />
      <div className="mt-3 h-3 w-full rounded bg-line/70" />
      <div className="mt-2 h-3 w-5/6 rounded bg-line/70" />
      <div className="mt-4 h-9 w-44 rounded-md bg-line" />
    </div>
  );
}
