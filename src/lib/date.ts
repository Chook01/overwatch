/**
 * Croatian needs three plural forms, not two: 1 dan / 2 dana / 5 dana,
 * 1 sat / 2 sata / 5 sati. Picking the wrong one reads as broken to a native
 * speaker, so every count that reaches the interface goes through here.
 */
type Forms = [one: string, few: string, many: string];

export function plural(n: number, [one, few, many]: Forms): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

const MINUTE: Forms = ["minuta", "minute", "minuta"];
const HOUR: Forms = ["sat", "sata", "sati"];
const DAY: Forms = ["dan", "dana", "dana"];
const MONTH: Forms = ["mjesec", "mjeseca", "mjeseci"];
const YEAR: Forms = ["godina", "godine", "godina"];
export const ORDERS: Forms = ["nalog", "naloga", "naloga"];
export const PHOTOS: Forms = ["fotografija", "fotografije", "fotografija"];

export function count(n: number, forms: Forms): string {
  return `${n} ${plural(n, forms)}`;
}

/**
 * PocketBase stores timestamps as "2024-12-19 21:50:41.805Z" — a space where
 * ISO 8601 wants a T. Safari and older engines return an Invalid Date for that
 * form, so normalise before parsing rather than trusting the runtime.
 */
export function parsePb(value: string): Date {
  return new Date(
    value
      .replace(" ", "T")
      // Instagram stamps its times "2026-09-23T08:05:35+0000" — an offset with
      // no colon, which ISO 8601 allows and several engines refuse. V8 copes,
      // so this never showed on the server; Safari is the one that would have
      // printed "—" on a phone.
      .replace(/([+-]\d{2})(\d{2})$/, "$1:$2"),
  );
}

/** "Upravo sada", "3 sata", "Jučer", "5 dana" — the mobile tracker's wording. */
export function timeAgo(value: string): string {
  const then = parsePb(value).getTime();
  if (Number.isNaN(then)) return "—";

  const minutes = Math.floor((Date.now() - then) / 60_000);
  if (minutes <= 0) return "Upravo sada";
  if (minutes < 60) return count(minutes, MINUTE);

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return count(hours, HOUR);

  const days = Math.floor(hours / 24);
  if (days === 1) return "Jučer";
  if (days < 30) return count(days, DAY);
  if (days < 365) return count(Math.floor(days / 30), MONTH);
  return count(Math.floor(days / 365), YEAR);
}

/** Whole days since the timestamp, for "koliko dugo stoji u statusu". */
export function daysSince(value: string): number {
  const then = parsePb(value).getTime();
  if (Number.isNaN(then)) return 0;
  return Math.max(0, Math.floor((Date.now() - then) / 86_400_000));
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "19.12.2024 21:50" — the format the tracker prints. */
export function formatDateTime(value: string): string {
  const d = parsePb(value);
  if (Number.isNaN(d.getTime())) return "—";
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "19.12.2024" for places where the time is noise. */
export function formatDate(value: string): string {
  const d = parsePb(value);
  if (Number.isNaN(d.getTime())) return "—";
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/**
 * Whether an order has been edited since it was written, recently enough to
 * be worth pointing at.
 *
 * The list is sorted by last touch but shows the creation date, so an order
 * from March can sit at the top reading "prije 6 mjeseci" with nothing to say
 * why. This is what says why.
 *
 * Two conditions, and the first matters as much as the second. A brand new
 * order has `updated` equal to `created`, so without the gap check every new
 * order would arrive already flagged as changed — which would make the mark
 * mean nothing. A minute of slack covers the write itself.
 */
export function recentlyChanged(
  created: string,
  updated: string,
  now: number = Date.now(),
  withinHours = 24,
): boolean {
  const born = parsePb(created).getTime();
  const touched = parsePb(updated).getTime();
  if (Number.isNaN(born) || Number.isNaN(touched)) return false;

  const edited = touched - born > 60_000;
  const recent = now - touched < withinHours * 3_600_000;
  // A clock that disagrees with the server's can put `touched` in the future;
  // that is still recent, and must not read as stale.
  return edited && recent;
}
