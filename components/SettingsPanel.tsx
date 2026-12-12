"use client";

import { CheckCheck, CircleCheck, Download, LogIn, Plus, RotateCcw, Trash2, Upload, X, Zap } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";

import {
  BNF_RECONNECT_URL,
  DEFAULT_EUROPRESSE_URL,
  ezproxyLink,
  LICENCE_ENTRY_URLS,
  DEFAULT_EZPROXY_PREFIX,
  isValidPortalUrl,
} from "@/lib/bnf-resolver";
import {
  COMPANION_LATEST_VERSION,
  COMPANION_SCRIPT_PATH,
  isCompanionOutdated,
  useCompanionVersion,
} from "@/lib/companion";
import {
  EUROPRESSE_DELAYS,
  exportFileName,
  isHttpUrl,
  parseImportedConfig,
  serializeConfigForExport,
  type AppConfig,
  type EuropresseDelay,
} from "@/lib/config";
import {
  addFeed,
  clearReadHistory,
  markArticlesRead,
  removeFeed,
  replaceConfig,
  restoreDefaultFeeds,
  setEuropresseDelay,
  updateFeed,
  updatePortal,
} from "@/lib/config-store";
import { plural } from "@/lib/format";
import { FEED_CATEGORIES, type AccessType, type FeedCategory, type FeedSource } from "@/lib/types";

import type { ToastTone } from "./Toast";

interface SettingsPanelProps {
  open: boolean;
  onClose: () => void;
  config: AppConfig;
  /** Identifiants des articles actuellement chargés et non lus. */
  unreadIds: string[];
  onNotify: (message: string, options?: { tone?: ToastTone; duration?: number }) => void;
}

const ACCESS_LABELS: Record<AccessType, string> = {
  europresse: "Europresse",
  ezproxy_direct: "Accès direct EZproxy",
};

export function SettingsPanel({ open, onClose, config, unreadIds, onNotify }: SettingsPanelProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = previous;
    };
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="settings-title"
      onClose={onClose}
      onClick={(event) => {
        // Clic sur l'arrière-plan (en dehors du contenu) : fermeture.
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-y-0 right-0 left-auto m-0 h-dvh max-h-dvh w-full max-w-md overflow-hidden border-0 bg-paper p-0 text-ink backdrop:bg-black/45 open:animate-drawer-in backdrop:animate-fade-in sm:border-l sm:border-line"
    >
      {open && (
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between border-b border-line px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-3">
            <h2 id="settings-title" className="font-serif text-2xl font-semibold">
              Réglages
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer les réglages"
              className="grid size-10 place-items-center rounded-md hover:bg-ink/5"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(2rem,env(safe-area-inset-bottom))]">
            <FeedsSection feeds={config.feeds} onNotify={onNotify} />
            <AddFeedSection onNotify={onNotify} />
            <PortalSection
              key={`${config.europresseUrl}\n${config.ezproxyPrefix}`}
              europresseUrl={config.europresseUrl}
              ezproxyPrefix={config.ezproxyPrefix}
              onNotify={onNotify}
            />
            <AutoOpenSection />
            <RecentSection delayHours={config.europresseDelayHours} />
            <ReadingSection
              unreadIds={unreadIds}
              readCount={Object.keys(config.readArticles).length}
              onNotify={onNotify}
            />
            <BackupSection config={config} onNotify={onNotify} />
            <AboutSection />
          </div>
        </div>
      )}
    </dialog>
  );
}

/* -------------------------------------------------------------------------- */

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="border-b border-line py-6 last:border-b-0">
      <h3 className="text-xs font-semibold tracking-[0.12em] text-muted uppercase">{title}</h3>
      {description && <p className="mt-1.5 text-sm leading-relaxed text-muted">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

const buttonClass =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-md border border-line bg-surface px-3 text-sm font-medium text-ink transition-colors hover:border-ink/40 disabled:cursor-not-allowed disabled:opacity-50";
const primaryButtonClass =
  "inline-flex h-9 items-center justify-center gap-1.5 rounded-md bg-ink px-3.5 text-sm font-medium text-paper transition-opacity hover:opacity-85 disabled:opacity-50";
const inputClass =
  "h-10 w-full rounded-md border border-line bg-surface px-3 text-base text-ink placeholder:text-muted focus:border-ink/40 focus:outline-none sm:text-sm";

function Switch({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-6 w-10 shrink-0 rounded-full border transition-colors ${
        checked ? "border-ink bg-ink" : "border-line bg-line"
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 size-[1.125rem] rounded-full bg-paper shadow-sm transition-transform ${
          checked ? "translate-x-4" : "translate-x-0"
        }`}
      />
    </button>
  );
}

function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/* --------------------------------- Journaux -------------------------------- */

function FeedsSection({ feeds, onNotify }: { feeds: FeedSource[]; onNotify: SettingsPanelProps["onNotify"] }) {
  const enabledCount = feeds.filter((feed) => feed.enabled).length;
  const groups = FEED_CATEGORIES.map((category) => ({
    category,
    feeds: feeds.filter((feed) => feed.category === category),
  })).filter((group) => group.feeds.length > 0);

  return (
    <Section
      title="Journaux"
      description={`${enabledCount} sur ${feeds.length} activés. Le mode d'accès détermine l'ouverture des articles : recherche du titre dans Europresse, ou accès direct au site via EZproxy.`}
    >
      <div className="space-y-5">
        {groups.map((group) => (
          <div key={group.category}>
            <h4 className="font-serif text-base font-semibold">{group.category}</h4>
            <ul className="mt-1 divide-y divide-line">
              {group.feeds.map((feed) => (
                <li key={feed.id} className="flex items-center gap-3 py-2.5">
                  <Switch
                    checked={feed.enabled}
                    onChange={(enabled) => updateFeed(feed.id, { enabled })}
                    label={`${feed.enabled ? "Désactiver" : "Activer"} ${feed.name}`}
                  />
                  <div className="min-w-0 flex-1">
                    <p className={`truncate text-sm font-medium ${feed.enabled ? "" : "text-muted"}`}>{feed.name}</p>
                    <p className="truncate text-xs text-muted">{hostname(feed.url)}</p>
                  </div>
                  <select
                    value={feed.accessType}
                    onChange={(event) => updateFeed(feed.id, { accessType: event.target.value as AccessType })}
                    aria-label={`Mode d'accès pour ${feed.name}`}
                    className="h-8 max-w-[9.5rem] rounded-md border border-line bg-surface px-1.5 text-xs text-ink"
                  >
                    <option value="europresse">{ACCESS_LABELS.europresse}</option>
                    <option value="ezproxy_direct">Accès direct</option>
                  </select>
                  {feed.custom && (
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm(`Supprimer le flux « ${feed.name} » ?`)) {
                          removeFeed(feed.id);
                          onNotify(`Flux « ${feed.name} » supprimé.`, { tone: "info" });
                        }
                      }}
                      aria-label={`Supprimer ${feed.name}`}
                      title="Supprimer ce flux"
                      className="grid size-8 place-items-center rounded-md text-muted hover:bg-ink/5 hover:text-accent"
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <button
        type="button"
        className={`${buttonClass} mt-4`}
        onClick={() => {
          restoreDefaultFeeds();
          onNotify("Journaux par défaut rétablis.", { tone: "info" });
        }}
      >
        <RotateCcw className="size-4" aria-hidden="true" />
        Rétablir les journaux par défaut
      </button>
    </Section>
  );
}

/* ------------------------------ Ajout d'un flux ----------------------------- */

function AddFeedSection({ onNotify }: { onNotify: SettingsPanelProps["onNotify"] }) {
  const formId = useId();
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [category, setCategory] = useState<FeedCategory>("Nationale");
  const [accessType, setAccessType] = useState<AccessType>("europresse");
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedName = name.trim();
    const trimmedUrl = url.trim();
    if (!trimmedName) {
      setError("Indiquez le nom du journal.");
      return;
    }
    if (!isHttpUrl(trimmedUrl)) {
      setError("L'adresse du flux doit commencer par https:// (ou http://).");
      return;
    }
    const result = addFeed({ name: trimmedName, url: trimmedUrl, category, accessType });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setError(null);
    setName("");
    setUrl("");
    onNotify(`Flux « ${trimmedName} » ajouté.`);
  };

  return (
    <Section
      title="Ajouter un flux RSS"
      description="Tout flux RSS ou Atom public. Choisissez « Accès direct EZproxy » uniquement si le site du journal fait partie des ressources proposées par la BnF."
    >
      <form onSubmit={handleSubmit} className="space-y-3" noValidate>
        <div>
          <label htmlFor={`${formId}-name`} className="mb-1 block text-sm font-medium">
            Nom du journal
          </label>
          <input
            id={`${formId}-name`}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="La Croix"
            maxLength={80}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor={`${formId}-url`} className="mb-1 block text-sm font-medium">
            Adresse du flux
          </label>
          <input
            id={`${formId}-url`}
            type="url"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            value={url}
            onChange={(event) => setUrl(event.target.value)}
            placeholder="https://www.exemple.fr/rss.xml"
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor={`${formId}-category`} className="mb-1 block text-sm font-medium">
            Catégorie
          </label>
          <select
            id={`${formId}-category`}
            value={category}
            onChange={(event) => setCategory(event.target.value as FeedCategory)}
            className={inputClass}
          >
            {FEED_CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </div>
        <fieldset>
          <legend className="mb-1 text-sm font-medium">Mode d&apos;accès</legend>
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(ACCESS_LABELS) as AccessType[]).map((value) => (
              <label
                key={value}
                className={`flex cursor-pointer items-center justify-center rounded-md border px-2 py-2 text-center text-sm transition-colors ${
                  accessType === value ? "border-ink bg-ink text-paper" : "border-line bg-surface hover:border-ink/40"
                }`}
              >
                <input
                  type="radio"
                  name={`${formId}-access`}
                  value={value}
                  checked={accessType === value}
                  onChange={() => setAccessType(value)}
                  className="sr-only"
                />
                {ACCESS_LABELS[value]}
              </label>
            ))}
          </div>
        </fieldset>
        {error && (
          <p role="alert" className="text-sm text-accent">
            {error}
          </p>
        )}
        <button type="submit" className={primaryButtonClass}>
          <Plus className="size-4" aria-hidden="true" />
          Ajouter le flux
        </button>
      </form>
    </Section>
  );
}

/* --------------------------------- Portail -------------------------------- */

function PortalSection({
  europresseUrl,
  ezproxyPrefix,
  onNotify,
}: {
  europresseUrl: string;
  ezproxyPrefix: string;
  onNotify: SettingsPanelProps["onNotify"];
}) {
  const formId = useId();
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const nextEuropresse = String(data.get("europresseUrl") ?? "").trim();
    const nextPrefix = String(data.get("ezproxyPrefix") ?? "").trim();
    if (!isValidPortalUrl(nextEuropresse) || !isValidPortalUrl(nextPrefix)) {
      setError("Les deux adresses doivent être des URLs complètes (https://…).");
      return;
    }
    setError(null);
    updatePortal({ europresseUrl: nextEuropresse, ezproxyPrefix: nextPrefix });
    onNotify("Adresses du portail enregistrées.");
  };

  return (
    <Section
      title="Portail BnF"
      description="Adresses utilisées pour ouvrir les articles. Elles passent par le proxy de la BnF et s'appuient sur votre session ouverte dans le navigateur."
    >
      <div className="mb-5 rounded-md border border-line bg-surface px-3 py-3">
        <p className="text-sm font-medium">Déconnecté de la BnF&nbsp;?</p>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          Si Europresse demande un identifiant ou affiche une erreur de session, rouvrez la session par
          l&apos;entrée officielle de la BnF avec votre compte lecteur, puis rouvrez l&apos;article. Le menu
          «&nbsp;Presse BnF&nbsp;» du script compagnon, dans Europresse, propose le même bouton.
        </p>
        <a href={BNF_RECONNECT_URL} target="_blank" rel="noopener noreferrer" className={`${primaryButtonClass} mt-3`}>
          <LogIn className="size-4" aria-hidden="true" />
          Se reconnecter à la BnF
        </a>
        <p className="mt-4 text-sm font-medium">Mediapart réservé aux abonnés&nbsp;?</p>
        <p className="mt-1 text-xs leading-relaxed text-muted">
          Mediapart ne reconnaît la BnF qu&apos;après un passage par sa page d&apos;entrée, au travers du proxy. Le
          script compagnon le fait avant chaque article ; sans lui, touchez ce bouton une fois par session, puis
          rouvrez l&apos;article. Il faut un Pass BnF Lecture/Culture ou Recherche.
        </p>
        <a
          href={ezproxyLink(
            isValidPortalUrl(ezproxyPrefix) ? ezproxyPrefix : DEFAULT_EZPROXY_PREFIX,
            LICENCE_ENTRY_URLS["mediapart.fr"],
          )}
          target="_blank"
          rel="noopener noreferrer"
          className={`${buttonClass} mt-3`}
        >
          Activer l&apos;accès Mediapart
        </a>
      </div>
      <form onSubmit={handleSubmit} className="space-y-3" noValidate>
        <div>
          <label htmlFor={`${formId}-europresse`} className="mb-1 block text-sm font-medium">
            Portail Europresse
          </label>
          <input
            id={`${formId}-europresse`}
            name="europresseUrl"
            type="url"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            defaultValue={europresseUrl}
            className={`${inputClass} font-mono text-xs sm:text-xs`}
          />
          <p className="mt-1 text-xs text-muted">
            Si Europresse demande un identifiant, ouvrez-le une fois depuis la page Europresse du site de la BnF
            pour démarrer la session, puis revenez ici.
          </p>
        </div>
        <div>
          <label htmlFor={`${formId}-ezproxy`} className="mb-1 block text-sm font-medium">
            Préfixe EZproxy (accès direct)
          </label>
          <input
            id={`${formId}-ezproxy`}
            name="ezproxyPrefix"
            type="url"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            defaultValue={ezproxyPrefix}
            className={`${inputClass} font-mono text-xs sm:text-xs`}
          />
          <p className="mt-1 text-xs text-muted">
            L&apos;adresse de l&apos;article est ajoutée à la suite : telle quelle après «&nbsp;url=&nbsp;», encodée
            après «&nbsp;qurl=&nbsp;».
          </p>
        </div>
        {error && (
          <p role="alert" className="text-sm text-accent">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={primaryButtonClass}>
            Enregistrer
          </button>
          <button
            type="button"
            className={buttonClass}
            disabled={europresseUrl === DEFAULT_EUROPRESSE_URL && ezproxyPrefix === DEFAULT_EZPROXY_PREFIX}
            onClick={() => {
              updatePortal({ europresseUrl: DEFAULT_EUROPRESSE_URL, ezproxyPrefix: DEFAULT_EZPROXY_PREFIX });
              onNotify("Adresses par défaut rétablies.", { tone: "info" });
            }}
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            Valeurs par défaut
          </button>
        </div>
      </form>
    </Section>
  );
}

/* --------------------------------- Lecture -------------------------------- */

function ReadingSection({
  unreadIds,
  readCount,
  onNotify,
}: {
  unreadIds: string[];
  readCount: number;
  onNotify: SettingsPanelProps["onNotify"];
}) {
  return (
    <Section title="Lecture">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={primaryButtonClass}
          disabled={unreadIds.length === 0}
          onClick={() => {
            markArticlesRead(unreadIds);
            onNotify(`${plural(unreadIds.length, "article marqué", "articles marqués")} comme lu${unreadIds.length > 1 ? "s" : ""}.`);
          }}
        >
          <CheckCheck className="size-4" aria-hidden="true" />
          Tout marquer comme lu
          {unreadIds.length > 0 && <span className="tabular-nums opacity-70">({unreadIds.length})</span>}
        </button>
        <button
          type="button"
          className={buttonClass}
          disabled={readCount === 0}
          onClick={() => {
            if (window.confirm("Effacer l'historique de lecture ? Tous les articles redeviendront non lus.")) {
              clearReadHistory();
              onNotify("Historique de lecture effacé.", { tone: "info" });
            }
          }}
        >
          Effacer l&apos;historique
        </button>
      </div>
    </Section>
  );
}

/* -------------------------------- Sauvegarde ------------------------------- */

function BackupSection({ config, onNotify }: { config: AppConfig; onNotify: SettingsPanelProps["onNotify"] }) {
  const fileInput = useRef<HTMLInputElement>(null);

  const handleExport = () => {
    const blob = new Blob([serializeConfigForExport(config)], { type: "application/json" });
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = exportFileName();
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    onNotify("Configuration exportée.");
  };

  const handleImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const imported = parseImportedConfig(await file.text());
      const summary = `${plural(imported.feeds.length, "flux", "flux")}, ${plural(
        Object.keys(imported.favorites).length,
        "favori",
      )}, ${plural(Object.keys(imported.readArticles).length, "article lu", "articles lus")}`;
      if (window.confirm(`Remplacer la configuration actuelle par celle du fichier ?\n\n${summary}`)) {
        replaceConfig(imported);
        onNotify(`Configuration importée : ${summary}.`);
      }
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Import impossible.", { tone: "info", duration: 6000 });
    } finally {
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  return (
    <Section
      title="Sauvegarde"
      description="La configuration (journaux, articles lus, favoris, adresses du portail) est enregistrée uniquement dans ce navigateur. Exportez-la pour la transférer sur un autre appareil."
    >
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass} onClick={handleExport}>
          <Download className="size-4" aria-hidden="true" />
          Exporter la configuration (JSON)
        </button>
        <button type="button" className={buttonClass} onClick={() => fileInput.current?.click()}>
          <Upload className="size-4" aria-hidden="true" />
          Importer une configuration
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(event) => void handleImport(event.target.files?.[0])}
        />
      </div>
    </Section>
  );
}

/* ----------------------------- Articles récents ---------------------------- */

const DELAY_LABELS: Record<EuropresseDelay, string> = { 0: "Tout afficher", 6: "6 h", 12: "12 h", 24: "24 h" };

function RecentSection({ delayHours }: { delayHours: EuropresseDelay }) {
  const formId = useId();
  return (
    <Section
      title="Articles récents"
      description="Europresse reprend surtout les éditions imprimées : un article publié sur le site du journal y arrive souvent plusieurs heures plus tard, parfois le lendemain, et certains articles réservés au web n'y arrivent jamais."
    >
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Masquer les articles Europresse publiés depuis moins de</legend>
        <div className="grid grid-cols-4 gap-2">
          {EUROPRESSE_DELAYS.map((value) => (
            <label
              key={value}
              className={`flex cursor-pointer items-center justify-center rounded-md border px-2 py-2 text-center text-sm transition-colors ${
                delayHours === value ? "border-ink bg-ink text-paper" : "border-line bg-surface hover:border-ink/40"
              }`}
            >
              <input
                type="radio"
                name={`${formId}-delay`}
                value={value}
                checked={delayHours === value}
                onChange={() => setEuropresseDelay(value)}
                className="sr-only"
              />
              {DELAY_LABELS[value]}
            </label>
          ))}
        </div>
      </fieldset>
      <p className="mt-3 text-xs leading-relaxed text-muted">
        Les journaux en accès direct (Mediapart, Arrêt sur images) ne sont pas concernés. Les favoris restent
        toujours visibles.
      </p>
    </Section>
  );
}

/* --------------------------------- À propos -------------------------------- */

function AutoOpenSection() {
  const version = useCompanionVersion();
  const outdated = isCompanionOutdated(version);
  const stepClass = "list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-muted";
  const summaryClass = "cursor-pointer py-1 text-sm font-medium text-ink";

  return (
    <Section
      title="Ouverture automatique"
      description={
        "Avec le script compagnon, \u00ab\u00a0Ouvrir dans Europresse\u00a0\u00bb lance seul la recherche du titre et ouvre l'article quand il est identifié. Plus rien à coller, et l'article s'affiche en mode lecture adapté au téléphone."
      }
    >
      <p
        className={`mb-4 flex items-start gap-2 rounded-md border px-3 py-2.5 text-sm ${
          version ? "border-ink/20 bg-surface text-ink" : "border-line text-muted"
        }`}
        role="status"
      >
        {version ? (
          <>
            <CircleCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
            <span>Script compagnon actif dans ce navigateur (version {version}).</span>
          </>
        ) : (
          <>
            <Zap className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>Script compagnon non détecté dans ce navigateur.</span>
          </>
        )}
      </p>

      {outdated && (
        <div className="mb-4 rounded-md border border-accent/40 px-3 py-2.5 text-sm leading-relaxed text-ink">
          <p className="font-medium">Mise à jour disponible : version {COMPANION_LATEST_VERSION}</p>
          <p className="mt-1 text-muted">
            Elle ouvre les articles de Mediapart après la page d&apos;entrée de la BnF, et ajoute dans Europresse et
            Mediapart un menu « Presse BnF » en bas à gauche (retour au fil, reconnexion, adresse de la page).
            Sur iPhone, dans Safari : touchez <strong className="text-ink">Installer le script</strong>{" "}
            ci-dessous, ouvrez le menu des extensions (à gauche de l&apos;adresse), touchez Userscripts et validez
            l&apos;installation : la nouvelle version remplace l&apos;ancienne.
          </p>
        </div>
      )}

      <details className="border-t border-line py-2" open={!version}>
        <summary className={summaryClass}>iPhone ou iPad (Safari)</summary>
        <ol className={`${stepClass} mt-2`}>
          <li>
            Installez l&apos;application gratuite <strong className="text-ink">Userscripts</strong> depuis
            l&apos;App Store, ouvrez-la une fois et acceptez le dossier proposé.
          </li>
          <li>
            Dans <strong className="text-ink">Réglages → Apps → Safari → Extensions</strong>, activez Userscripts
            et autorisez-la sur tous les sites web.
          </li>
          <li>
            Dans Safari, touchez <strong className="text-ink">Installer le script</strong> ci-dessous, puis ouvrez
            le menu des extensions (à gauche de l&apos;adresse), touchez Userscripts et installez le script.
          </li>
          <li>
            Lisez la presse dans un <strong className="text-ink">onglet Safari</strong> : les extensions ne
            fonctionnent ni dans Chrome sur iPhone, ni dans une app ajoutée à l&apos;écran d&apos;accueil.
          </li>
        </ol>
      </details>

      <details className="border-t border-b border-line py-2">
        <summary className={summaryClass}>Ordinateur (Chrome ou Edge)</summary>
        <ol className={`${stepClass} mt-2`}>
          <li>
            Installez l&apos;extension <strong className="text-ink">Tampermonkey</strong> depuis le Chrome Web
            Store.
          </li>
          <li>
            Si Chrome le demande, activez <strong className="text-ink">Autoriser les scripts utilisateur</strong>{" "}
            dans les détails de l&apos;extension.
          </li>
          <li>
            Cliquez sur <strong className="text-ink">Installer le script</strong> ci-dessous, puis sur Installer
            dans Tampermonkey.
          </li>
        </ol>
      </details>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <a href={COMPANION_SCRIPT_PATH} target="_blank" rel="noopener" className={primaryButtonClass}>
          <Download className="size-4" aria-hidden="true" />
          Installer le script
        </a>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-muted">
        Le script agit seulement dans votre navigateur, avec votre session BnF : il remplit la recherche
        d&apos;Europresse et ouvre l&apos;article s&apos;il n&apos;y a qu&apos;un résultat, ou celui du journal d&apos;origine.
        Sinon, la liste des résultats s&apos;affiche, filtrée sur ce journal s&apos;il en compte plusieurs. Le titre
        reste copié dans le presse-papiers en secours. L&apos;article s&apos;ouvre de lui-même en mode lecture (taille du
        texte, thème clair, sépia ou sombre) ; «&nbsp;Version d&apos;origine&nbsp;», en fin d&apos;article, revient à la
        page d&apos;Europresse. Sur une page d&apos;article restée telle quelle, touchez le bouton «&nbsp;Mode
        lecture&nbsp;» en bas à droite.
      </p>
    </Section>
  );
}

function AboutSection() {
  return (
    <Section title="À propos">
      <div className="space-y-2 text-sm leading-relaxed text-muted">
        <p>
          Presse BnF lit uniquement des flux RSS publics. Pour lire un article, l&apos;application vous redirige
          vers les adresses officielles du proxy de la BnF (<span className="font-mono text-xs">bnf.idm.oclc.org</span>)
          : l&apos;accès repose sur votre propre session, ouverte avec votre carte de lecteur.
        </p>
        <p>
          Aucun identifiant n&apos;est demandé ni stocké, et le serveur de l&apos;application n&apos;interroge
          jamais Europresse. Le script compagnon facultatif agit uniquement dans votre navigateur.
        </p>
      </div>
    </Section>
  );
}
