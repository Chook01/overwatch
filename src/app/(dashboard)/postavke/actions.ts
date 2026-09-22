"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { auth } from "@/auth";
import {
  DEFAULT_PROMPT, readSettings, writeSettings, hintFor,
  type Settings,
} from "@/lib/settings";
import { pingWoo, WooError } from "@/lib/woocommerce";

export type SaveState = { ok?: string; error?: string; apiKeyHint?: string };

const Form = z.object({
  baseUrl: z.string().trim().url("Adresa servisa nije ispravan URL."),
  model: z.string().trim(),
  prompt: z.string().trim().min(1, "Upute ne smiju biti prazne."),
  temperature: z.coerce.number().min(0).max(2),
  batchSize: z.coerce.number().int().min(1).max(500),
  requestDelayMs: z.coerce.number().int().min(0).max(10_000),
  verifyAgainstSource: z.coerce.boolean(),
  autoAccept: z.enum(["none", "high", "high-medium"]),
  wooUrl: z.union([z.literal(""), z.string().trim().url("Adresa trgovine nije ispravan URL.")]),
  wooStatuses: z.string().trim(),
  wooPushTracking: z.coerce.boolean(),
  wooCompleteOnPaid: z.coerce.boolean(),
});

export async function saveSettings(
  _prev: SaveState,
  form: FormData,
): Promise<SaveState> {
  if (!(await auth())?.user) return { error: "Niste prijavljeni." };

  const parsed = Form.safeParse({
    baseUrl: form.get("baseUrl") ?? "",
    model: form.get("model") ?? "",
    prompt: form.get("prompt") ?? "",
    temperature: form.get("temperature") ?? 0,
    batchSize: form.get("batchSize") ?? 20,
    requestDelayMs: form.get("requestDelayMs") ?? 250,
    verifyAgainstSource: form.get("verifyAgainstSource") === "on",
    autoAccept: form.get("autoAccept") ?? "none",
    wooUrl: form.get("wooUrl") ?? "",
    wooStatuses: form.get("wooStatuses") ?? "processing,on-hold",
    wooPushTracking: form.get("wooPushTracking") === "on",
    wooCompleteOnPaid: form.get("wooCompleteOnPaid") === "on",
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Neispravni podaci." };
  }

  const current = await readSettings();
  const typed = String(form.get("apiKey") ?? "");
  const clearKey = form.get("clearApiKey") === "on";

  // An empty key field means "leave it alone", not "erase it" — the field is
  // rendered blank on every load, because the key is never sent to the browser.
  const apiKey = clearKey ? "" : typed.trim() ? typed.trim() : current.apiKey;

  // Each secret follows the same rule as the AI key: blank means unchanged,
  // and a tickbox is the only way to erase one.
  const wooKey = form.get("clearWooKey") === "on"
    ? ""
    : String(form.get("wooKey") ?? "").trim() || current.wooKey;
  const wooSecret = form.get("clearWooSecret") === "on"
    ? ""
    : String(form.get("wooSecret") ?? "").trim() || current.wooSecret;

  const next: Settings = { ...current, ...parsed.data, apiKey, wooKey, wooSecret };
  try {
    await writeSettings(next);
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? `Spremanje nije uspjelo: ${error.message}`
          : "Spremanje nije uspjelo.",
    };
  }

  revalidatePath("/postavke");
  return {
    ok: clearKey ? "Spremljeno. Ključ je obrisan." : "Spremljeno.",
    apiKeyHint: hintFor(apiKey),
  };
}

export async function resetPrompt(): Promise<string> {
  return DEFAULT_PROMPT;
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
