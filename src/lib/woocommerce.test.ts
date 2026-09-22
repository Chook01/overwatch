/**
 * The shop-order mapping, tested against a payload shaped like the real thing.
 *
 * This is the half that cannot be checked against a live store from here, and
 * a quiet mistake in it produces orders that look plausible and are wrong.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  wooAddress, wooClientName, wooDescription, wooItems, type WooOrder,
} from "./woocommerce.ts";

const base: WooOrder = {
  id: 4821,
  number: "4821",
  status: "processing",
  currency: "BAM",
  total: "95.00",
  date_created: "2026-09-20T10:14:02",
  customer_note: "Molim gravuru 'Obitelj Perić'",
  billing: {
    first_name: "Antonija", last_name: "Pezer",
    address_1: "Dr. Franje Tuđmana 44", address_2: "",
    city: "Grude", postcode: "88340",
    phone: "063 505 501", email: "a@example.com",
  },
  shipping: {
    first_name: "", last_name: "",
    address_1: "", address_2: "", city: "", postcode: "",
  },
  line_items: [
    { id: 1, name: "Daska za rezanje 40x25", quantity: 1, price: 45, total: "45.00" },
    { id: 2, name: "Pločka 0,5l", quantity: 2, price: 25, total: "50.00" },
  ],
};

test("the customer's name comes from billing", () => {
  assert.equal(wooClientName(base), "Antonija Pezer");
});

test("shipping wins over billing when the shop has one", () => {
  const shipped: WooOrder = {
    ...base,
    shipping: {
      first_name: "Marin", last_name: "Kokalović",
      address_1: "Služanj 39", address_2: "", city: "Čitluk", postcode: "88260",
    },
  };
  assert.equal(wooAddress(shipped), "Marin Kokalović\nSlužanj 39\n88260 Čitluk");
  // The order is still the buyer's, even when it ships elsewhere.
  assert.equal(wooClientName(shipped), "Antonija Pezer");
});

test("a billing-only order still yields a usable address", () => {
  assert.equal(wooAddress(base), "Antonija Pezer\nDr. Franje Tuđmana 44\n88340 Grude");
});

test("an order with no name at all is still identifiable", () => {
  const anon: WooOrder = {
    ...base,
    billing: { ...base.billing, first_name: "", last_name: "" },
  };
  assert.equal(wooClientName(anon), "Web Shop #4821");
});

test("line items keep their quantity and unit price", () => {
  assert.deepEqual(wooItems(base), [
    { product: "Daska za rezanje 40x25", size: null, quantity: 1, unitPriceKm: 45 },
    { product: "Pločka 0,5l", size: null, quantity: 2, unitPriceKm: 25 },
  ]);
});

test("a missing or odd quantity does not become zero", () => {
  const odd: WooOrder = {
    ...base,
    line_items: [{ id: 1, name: "x", quantity: 0, price: Number("nije broj"), total: "0" }],
  };
  const [item] = wooItems(odd);
  assert.equal(item.quantity, 1);
  assert.equal(item.unitPriceKm, null);
});

test("the description stands alone, because the phone app shows only that", () => {
  const text = wooDescription(base);
  assert.match(text, /^Web Shop #4821/);
  assert.match(text, /1× Daska za rezanje 40x25 — 45 BAM/);
  assert.match(text, /2× Pločka 0,5l — 25 BAM/);
  assert.match(text, /Dr\. Franje Tuđmana 44/);
  assert.match(text, /063 505 501/);
  assert.match(text, /Napomena kupca: Molim gravuru/);
  // No run of blank lines: this is read on a phone.
  assert.equal(/\n{3,}/.test(text), false);
});

test("an order with no note and no phone has no dangling blanks", () => {
  const bare: WooOrder = {
    ...base,
    customer_note: "",
    billing: { ...base.billing, phone: "" },
  };
  const text = wooDescription(bare);
  assert.equal(/\n{3,}/.test(text), false);
  assert.equal(text.trim(), text);
  assert.equal(text.includes("Napomena"), false);
});
