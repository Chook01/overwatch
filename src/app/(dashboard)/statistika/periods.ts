import { parsePb } from "@/lib/date";

export const PERIODS = {
  sve: "Sve vrijeme",
  mjesec: "Ovaj mjesec",
  "prosli-mjesec": "Prošli mjesec",
  godina: "Ova godina",
  "prosla-godina": "Prošla godina",
} as const;

export type PeriodKey = keyof typeof PERIODS;

export function isPeriod(value: string | undefined): value is PeriodKey {
  return value !== undefined && value in PERIODS;
}

/**
 * Half-open range [from, to): an order created at exactly midnight on the 1st
 * belongs to the new month, not the old one.
 */
export function periodRange(key: PeriodKey): { from: Date; to: Date } | null {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();

  switch (key) {
    case "sve":
      return null;
    case "mjesec":
      return { from: new Date(year, month, 1), to: new Date(year, month + 1, 1) };
    case "prosli-mjesec":
      return { from: new Date(year, month - 1, 1), to: new Date(year, month, 1) };
    case "godina":
      return { from: new Date(year, 0, 1), to: new Date(year + 1, 0, 1) };
    case "prosla-godina":
      return { from: new Date(year - 1, 0, 1), to: new Date(year, 0, 1) };
  }
}

export function inPeriod(created: string, range: { from: Date; to: Date } | null) {
  if (!range) return true;
  const at = parsePb(created).getTime();
  if (Number.isNaN(at)) return false;
  return at >= range.from.getTime() && at < range.to.getTime();
}
