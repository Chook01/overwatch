/** The four states an order moves through, as stored by PocketBase. */
export type OrderStatus = "order" | "done" | "delivery" | "payment";

/** Where the order came from. `unknown` is the fallback for older records. */
export type OrderLocation =
  | "shop"
  | "graver_elite"
  | "daske_za_rezanje"
  | "olx"
  | "messenger"
  | "whatsapp"
  | "personal"
  | "unknown";

/**
 * An order record.
 *
 * `trackingNumber` and `createdBy` are optional on purpose: the collection
 * gained them after the restored backup was taken, so records written before
 * that simply do not carry the keys. Treat both as "may be absent" rather than
 * "empty string" — see lib/pocketbase.ts, which normalises them on read.
 */
export interface Order {
  id: string;
  collectionId: string;
  collectionName: string;
  client: string;
  description: string;
  status: OrderStatus;
  location: OrderLocation;
  images: string[];
  trackingNumber: string;
  createdBy: string;
  /**
   * Display name for `createdBy`, resolved through PocketBase's `expand`.
   * Empty when the order has no author or when the account is not readable —
   * the users collection only exposes a record to the account that owns it.
   */
  createdByName: string;
  created: string;
  updated: string;

  /**
   * Fields read out of `description` by the extraction tool and accepted by a
   * person. Absent on every order that has not been through it, which is most
   * of them — `extractedAt` is what says whether the rest mean anything.
   */
  price: number | null;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  items: OrderItem[];
  extractedAt: string;
}

/** One line of an order, as accepted in the review screen. */
export interface OrderItem {
  product: string;
  size: string | null;
  quantity: number;
  unitPriceKm: number | null;
}

/** A PocketBase user account. */
export interface PbUser {
  id: string;
  username: string;
  name: string;
  email: string;
  avatar: string;
  accentColor?: string;
  selfCreatedOrdersOnly: boolean;
}

/** One leg of a parcel's journey, from the tracking service. */
export interface TrackingEvent {
  location: string;
  statusName: string;
  statusTime: string;
  statusCode?: string;
  statusRemark?: string | null;
}

/** A page of records as PocketBase returns it. */
export interface PbList<T> {
  items: T[];
  page: number;
  perPage: number;
  totalItems: number;
  totalPages: number;
}
