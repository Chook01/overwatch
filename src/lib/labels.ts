import type { OrderLocation, OrderStatus } from "./types";

/**
 * Croatian labels for the stored enum values. The database keeps English keys;
 * nothing in the interface shows them.
 */
export const STATUS_LABEL: Record<OrderStatus, string> = {
  order: "Naručeno",
  done: "Gotovo",
  delivery: "Poslano",
  payment: "Plaćeno",
};

/** Board columns and the status filter both read the order from here. */
export const STATUS_ORDER: OrderStatus[] = ["order", "done", "delivery", "payment"];

export const LOCATION_LABEL: Record<OrderLocation, string> = {
  shop: "Web Shop",
  graver_elite: "graver.elite",
  daske_za_rezanje: "daske_za_rezanje",
  olx: "OLX.ba",
  messenger: "Messenger",
  whatsapp: "WhatsApp",
  personal: "Uživo",
  unknown: "—",
};

export const LOCATION_ORDER: OrderLocation[] = [
  "graver_elite",
  "daske_za_rezanje",
  "shop",
  "olx",
  "whatsapp",
  "messenger",
  "personal",
  "unknown",
];

/**
 * Tailwind classes per status. Semantic colour, deliberately separate from the
 * brass accent: brass marks what you can *do*, these mark what something *is*.
 */
export const STATUS_CLASS: Record<OrderStatus, string> = {
  order:
    "border-stone-300 bg-stone-100 text-stone-600 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-300",
  done: "border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-400",
  delivery:
    "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-400",
  payment:
    "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400",
};

/** The rule the board's column heading uses for its underline. */
export const STATUS_BORDER: Record<OrderStatus, string> = {
  order: "border-stone-400 dark:border-stone-500",
  done: "border-amber-500",
  delivery: "border-blue-500",
  payment: "border-emerald-500",
};

/**
 * The statuses a given filter can return.
 *
 * The board must draw its columns from this rather than from STATUS_ORDER:
 * under the default "active" filter a Plaćeno column can never hold anything,
 * and an always-empty column reads as "no paid orders" when the truth is "you
 * are not looking at them".
 */
export function statusesFor(filter: string): OrderStatus[] {
  if (filter === "active") return ["order", "done", "delivery"];
  if (filter === "all" || filter === "") return STATUS_ORDER;
  return STATUS_ORDER.filter((s) => s === filter);
}
