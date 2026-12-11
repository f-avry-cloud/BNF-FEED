const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const shortDate = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });
const shortDateWithYear = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  year: "numeric",
});
const fullDate = new Intl.DateTimeFormat("fr-FR", { dateStyle: "full", timeStyle: "short" });
const headerDate = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long",
  day: "numeric",
  month: "long",
});

/** « à l'instant », « il y a 5 min », « il y a 2 h », « il y a 3 jours », « 12 déc. » */
export function formatRelativeTime(iso: string | null, now: number): string {
  if (!iso || !now) return "";
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return "";
  const diff = Math.max(0, now - time);
  if (diff < MINUTE) return "à l'instant";
  if (diff < HOUR) return `il y a ${Math.floor(diff / MINUTE)} min`;
  if (diff < DAY) return `il y a ${Math.floor(diff / HOUR)} h`;
  const days = Math.floor(diff / DAY);
  if (days < 7) return `il y a ${days} jour${days > 1 ? "s" : ""}`;
  const date = new Date(time);
  return new Date(now).getFullYear() === date.getFullYear()
    ? shortDate.format(date)
    : shortDateWithYear.format(date);
}

/** Date complète, pour les infobulles. */
export function formatFullDate(iso: string | null): string {
  if (!iso) return "";
  const time = Date.parse(iso);
  return Number.isNaN(time) ? "" : fullDate.format(new Date(time));
}

/** « Jeudi 11 décembre » */
export function formatHeaderDate(now: number): string {
  if (!now) return "";
  const text = headerDate.format(new Date(now));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Accord simple : `plural(3, "article")` → « 3 articles ». */
export function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count.toLocaleString("fr-FR")} ${count > 1 ? pluralForm : singular}`;
}
