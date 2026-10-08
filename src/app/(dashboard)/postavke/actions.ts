"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import { readSettings, writeSettings, hintFor } from "@/lib/settings";
import { applySection } from "@/lib/settingsForm";
import { MAX_MESSAGE_BYTES } from "@/lib/instagram";
import {
  moveQuickReply, removeQuickReply, upsertQuickReply, type QuickReply,
} from "@/lib/replies";
import {
  checkImage, MAX_QUICK_PHOTOS, moveItem, renameItem, type QuickPhoto,
} from "@/lib/media";
import { deleteMedia, saveMedia } from "@/lib/mediaStore";
import { pingWoo, WooError } from "@/lib/woocommerce";
import { pingWordPress, WpError } from "@/lib/wordpress";
import {
  daysLeft, exchangeIgToken, igIdentity, IgError, refreshIgToken,
  type TokenLife,
} from "@/lib/instagram";
import {
  getAccount, putAccount, readAccounts, removeAccount, toView,
  type IgAccountView,
} from "@/lib/instagramAccounts";

export type SaveState = { ok?: string; error?: string; apiKeyHint?: string };

export async function saveSettings(
  _prev: SaveState,
  form: FormData,
): Promise<SaveState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };

  const current = await readSettings();
  const result = applySection(current, String(form.get("section") ?? ""), form);
  if (!result.ok) return { error: result.error };

  try {
    await writeSettings(result.settings);
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? `Spremanje nije uspjelo: ${error.message}`
          : "Spremanje nije uspjelo.",
    };
  }

  // The whole app, not one page: switching a feature off changes the menu in
  // the shared layout, and a key or model change affects every tool's page.
  revalidatePath("/", "layout");
  return {
    ok: result.cleared.length > 0 ? "Spremljeno. Ključ je obrisan." : "Spremljeno.",
    apiKeyHint: hintFor(result.settings.apiKey),
  };
}

export type TestState = {
  ok?: boolean;
  status?: number;
  ms?: number;
  raw?: string;
  parsed?: unknown;
  error?: string;
};

/**
 * One real call against the configured gateway with a sample note, so a wrong
 * model id or a dead key is visible here rather than eight hundred calls into
 * a batch run.
 */
export async function testExtraction(note: string): Promise<TestState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };

  const s = await readSettings();
  if (!s.apiKey) return { error: "Nije postavljen API ključ." };
  if (!s.model) return { error: "Nije odabran model." };

  const started = Date.now();
  try {
    const res = await fetch(`${s.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${s.apiKey}`,
      },
      body: JSON.stringify({
        model: s.model,
        temperature: s.temperature,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: s.prompt },
          // Fenced and labelled so the note reads as material to work on
          // rather than as part of the instructions.
          { role: "user", content: `NOTE:\n"""\n${note}\n"""` },
        ],
      }),
      cache: "no-store",
    });

    const ms = Date.now() - started;
    const text = await res.text();
    if (!res.ok) {
      return { ok: false, status: res.status, ms, raw: text.slice(0, 1200) };
    }

    let content = text;
    try {
      const body = JSON.parse(text);
      content = body?.choices?.[0]?.message?.content ?? text;
    } catch {
      // Left as the raw body; the screen shows whatever came back.
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(content);
    } catch {
      parsed = undefined;
    }

    return { ok: true, status: res.status, ms, raw: String(content).slice(0, 4000), parsed };
  } catch (error) {
    return {
      ok: false,
      ms: Date.now() - started,
      error:
        error instanceof Error
          ? `Poziv nije uspio: ${error.message}`
          : "Poziv nije uspio.",
    };
  }
}

export type ShopTestState = { ok?: string; error?: string };

/** One real call to the shop, so a wrong key says so here and not mid-import. */
export async function testShop(): Promise<ShopTestState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };
  const settings = await readSettings();
  try {
    const { orders } = await pingWoo(settings);
    return { ok: `Veza radi. Trgovina prijavljuje ${orders} narudžbi u odabranim statusima.` };
  } catch (error) {
    return { error: error instanceof WooError ? error.message : "Provjera nije uspjela." };
  }
}

export type WpTestState = { ok?: string; error?: string };

/**
 * One real call to WordPress, checking both halves of what publishing needs:
 * that the application password authenticates, and that the account behind it
 * may actually upload a file. A user who can log in but cannot upload fails
 * otherwise only once a listing is half-made.
 */
export async function testWordPress(): Promise<WpTestState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };
  const settings = await readSettings();
  try {
    const { name, canUpload } = await pingWordPress(settings);
    return canUpload
      ? { ok: `Veza radi. Prijavljen kao ${name}, smije slati slike.` }
      : { error: `Prijava radi kao ${name}, ali taj račun ne smije slati slike. Treba mu barem uloga Author.` };
  } catch (error) {
    return { error: error instanceof WpError ? error.message : "Provjera nije uspjela." };
  }
}

/* ------------------------------------------------------------ Instagram */

export type IgState = {
  accounts?: IgAccountView[];
  ok?: string;
  error?: string;
};

export async function listInstagram(): Promise<IgState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };
  return { accounts: (await readAccounts()).map(toView) };
}

/**
 * Connect an account from a token pasted out of the App Dashboard.
 *
 * The token identifies itself — one call says which account it belongs to —
 * so nothing has to be typed twice and a token pasted into the wrong row is
 * impossible.
 *
 * Its lifetime is worked out rather than assumed. A long-lived token refreshes
 * and reports 60 days; a short-lived one refuses that and has to be exchanged,
 * which needs the app secret. When neither works the token is still kept, with
 * the expiry recorded as unknown, because a working token with no known expiry
 * is far better than a refusal.
 */
export async function connectInstagram(rawToken: string): Promise<IgState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };

  const token = rawToken.trim();
  if (!token) return { error: "Zalijepite token." };

  const settings = await readSettings();

  let identity;
  try {
    identity = await igIdentity(token, settings);
  } catch (error) {
    return {
      error: error instanceof IgError ? error.message : "Token nije prihvaćen.",
    };
  }
  if (!identity.userId) return { error: "Instagram nije vratio oznaku računa." };

  let life: TokenLife = { token, expiresAt: null };
  let note = "Token je spremljen, ali Instagram nije rekao dokad vrijedi.";

  try {
    life = await refreshIgToken(token);
    note = "Token je dugoročan i produžen za još 60 dana.";
  } catch {
    if (settings.igAppSecret) {
      try {
        life = await exchangeIgToken(token, settings.igAppSecret);
        note = "Kratkoročni token je zamijenjen dugoročnim.";
      } catch {
        // Both refused: kept as it is, with the expiry unknown.
      }
    }
  }

  await putAccount({
    userId: identity.userId,
    username: identity.username,
    token: life.token,
    expiresAt: life.expiresAt,
    connectedAt: new Date().toISOString(),
    refreshedAt: life.expiresAt ? new Date().toISOString() : null,
  });

  revalidatePath("/postavke");
  return {
    accounts: (await readAccounts()).map(toView),
    ok: `Povezan @${identity.username}. ${note}`,
  };
}

export async function refreshInstagram(userId: string): Promise<IgState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };

  const account = await getAccount(userId);
  if (!account) return { error: "Račun nije pronađen." };

  try {
    const life = await refreshIgToken(account.token);
    await putAccount({
      ...account,
      token: life.token,
      expiresAt: life.expiresAt ?? account.expiresAt,
      refreshedAt: new Date().toISOString(),
    });
  } catch (error) {
    return {
      accounts: (await readAccounts()).map(toView),
      error:
        error instanceof IgError
          ? `Produženje nije uspjelo: ${error.message}`
          : "Produženje nije uspjelo.",
    };
  }

  revalidatePath("/postavke");
  return {
    accounts: (await readAccounts()).map(toView),
    ok: "Token je produžen.",
  };
}

export async function disconnectInstagram(userId: string): Promise<IgState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };
  await removeAccount(userId);
  revalidatePath("/postavke");
  return { accounts: (await readAccounts()).map(toView), ok: "Račun je uklonjen." };
}

/** One real call per connected account, naming who answered. */
export async function testInstagram(): Promise<IgState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };

  const settings = await readSettings();
  const accounts = await readAccounts();
  if (accounts.length === 0) return { error: "Nije povezan nijedan račun." };

  const lines: string[] = [];
  for (const account of accounts) {
    try {
      const identity = await igIdentity(account.token, settings);
      const left = daysLeft(account.expiresAt);
      lines.push(
        `@${identity.username} (${identity.accountType || "?"})` +
          (left === null ? " — vrijedi nepoznato dokad" : ` — još ${left} dana`),
      );
    } catch (error) {
      lines.push(
        `@${account.username} — ${error instanceof IgError ? error.message : "ne odgovara"}`,
      );
    }
  }
  return { accounts: accounts.map(toView), ok: lines.join(" · ") };
}

/* ------------------------------------------------------ saved answers */

export type QuickRepliesState = { list?: QuickReply[]; error?: string; ok?: string };

/**
 * Saved answers are a list, not a form field, so they get their own actions
 * rather than going through applySection: each change is one add, edit,
 * removal or move, applied to the list as it is in the file right now.
 */
async function changeQuickReplies(
  change: (list: QuickReply[]) => { ok: true; list: QuickReply[] } | { ok: false; error: string },
  ok: string,
): Promise<QuickRepliesState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };
  const current = await readSettings();
  const result = change(current.quickReplies);
  if (!result.ok) return { error: result.error, list: current.quickReplies };
  await writeSettings({ ...current, quickReplies: result.list });
  revalidatePath("/poruke");
  return { list: result.list, ok };
}

export async function saveQuickReply(input: { id?: string; title: string; text: string }) {
  const id = input.id || crypto.randomUUID().slice(0, 8);
  return changeQuickReplies(
    (list) => upsertQuickReply(list, { ...input, id }, MAX_MESSAGE_BYTES),
    input.id ? "Odgovor je spremljen." : "Odgovor je dodan.",
  );
}

export async function deleteQuickReply(id: string) {
  return changeQuickReplies((list) => ({ ok: true, list: removeQuickReply(list, id) }), "Odgovor je uklonjen.");
}

export async function reorderQuickReply(id: string, by: -1 | 1) {
  return changeQuickReplies((list) => ({ ok: true, list: moveQuickReply(list, id, by) }), "");
}

/* ------------------------------------------------------------ webhook */

/**
 * A fresh verify token for Meta's webhook check. Replacing it means pasting
 * the new one into Meta too; the old one stops working at once.
 */
export async function generateWebhookToken(): Promise<{ token?: string; error?: string }> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };
  const current = await readSettings();
  const token = randomBytes(24).toString("base64url");
  await writeSettings({ ...current, igWebhookToken: token });
  revalidatePath("/postavke");
  return { token };
}

/* ------------------------------------------------------- quick photos */

export type QuickPhotosState = { list?: QuickPhoto[]; error?: string; ok?: string };

export async function addQuickPhoto(form: FormData): Promise<QuickPhotosState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };
  const title = String(form.get("title") ?? "").trim();
  const file = form.get("photo");
  if (!title) return { error: "Upišite naziv." };
  if (title.length > 60) return { error: "Naziv je predug." };
  if (!(file instanceof File)) return { error: "Odaberite sliku." };
  const problem = checkImage(file.type, file.size);
  if (problem) return { error: problem };

  const current = await readSettings();
  if (current.quickPhotos.length >= MAX_QUICK_PHOTOS) {
    return { error: `Najviše ${MAX_QUICK_PHOTOS} brzih slika.`, list: current.quickPhotos };
  }
  const mediaId = await saveMedia(new Uint8Array(await file.arrayBuffer()), file.type, "quick");
  const list = [...current.quickPhotos, { id: crypto.randomUUID().slice(0, 8), title, mediaId }];
  await writeSettings({ ...current, quickPhotos: list });
  revalidatePath("/poruke");
  return { list, ok: "Slika je dodana." };
}

export async function removeQuickPhoto(id: string): Promise<QuickPhotosState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };
  const current = await readSettings();
  const photo = current.quickPhotos.find((p) => p.id === id);
  const list = current.quickPhotos.filter((p) => p.id !== id);
  await writeSettings({ ...current, quickPhotos: list });
  // The file goes too. A copy already sent stays in the customer's thread —
  // Instagram keeps its own.
  if (photo) await deleteMedia(photo.mediaId);
  revalidatePath("/poruke");
  return { list, ok: "Slika je uklonjena." };
}

export async function moveQuickPhoto(id: string, by: -1 | 1): Promise<QuickPhotosState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };
  const current = await readSettings();
  const list = moveItem(current.quickPhotos, id, by);
  await writeSettings({ ...current, quickPhotos: list });
  revalidatePath("/poruke");
  return { list };
}

export async function renameQuickPhoto(id: string, title: string): Promise<QuickPhotosState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };
  const current = await readSettings();
  const result = renameItem(current.quickPhotos, id, title);
  if (!result.ok) return { error: result.error, list: current.quickPhotos };
  await writeSettings({ ...current, quickPhotos: result.list });
  revalidatePath("/poruke");
  return { list: result.list, ok: "Spremljeno." };
}
