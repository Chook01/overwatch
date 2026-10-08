"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { formatDateTime, timeAgo } from "@/lib/date";
import { transcript, type IgAttachment } from "@/lib/instagram";
import type { QuickReply } from "@/lib/replies";
import type { QuickPhoto } from "@/lib/media";
import {
  listThreads, loadMessages, pollThreads, proposeOrder, readThread, saveOrder, sendPhoto, sendReply,
  type MessageView, type OrderDraft, type ThreadsState, type ThreadView,
} from "./actions";
import { OrderDraftPane } from "./OrderDraftPane";
import { photoSrc, ReplyBox, type PendingPhoto } from "./ReplyBox";

const secondary =
  "rounded-md border border-stone-300 px-3 py-1.5 text-sm text-stone-700 hover:bg-stone-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800";
const primary =
  "rounded-md bg-brass-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-brass-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-offset-2 disabled:opacity-50 dark:bg-brass-400 dark:text-stone-900 dark:hover:bg-brass-300 dark:focus-visible:ring-offset-stone-950";

export function Inbox({
  initial, quickReplies, quickPhotos = [],
}: {
  initial: ThreadsState;
  quickReplies: QuickReply[];
  quickPhotos?: QuickPhoto[];
}) {
  const [state, setState] = useState(initial);
  const [checks, setChecks] = useState(0);
  const [openId, setOpenId] = useState<string | null>(
    initial.threads?.[0]?.key ?? null,
  );
  // Whether a thread was chosen rather than just being the one on top. Only a
  // real choice replaces the list on a phone; otherwise opening the page would
  // land straight in a conversation with no way back but the browser.
  const [picked, setPicked] = useState(false);
  /**
   * Every thread's messages, held by conversation id.
   *
   * The server sends them all with the list, so switching is a lookup rather
   * than a request. A thread that failed server-side is simply absent and is
   * fetched on opening — the cache is a store of what is known, not a claim
   * that everything is known.
   */
  const [cache, setCache] = useState<Record<string, MessageView[]>>(
    initial.messages ?? {},
  );
  const [loading, setLoading] = useState(false);
  const [working, setWorking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  /** The proposed order beside the thread it was read from, before any write. */
  const [draft, setDraft] = useState<{ threadId: string; value: OrderDraft } | null>(null);
  const [extracted, setExtracted] = useState(false);
  /** Empty means every account; otherwise only that one's threads. */
  const [accountFilter, setAccountFilter] = useState("");
  const [polledAt, setPolledAt] = useState<string | null>(null);
  /** What is typed in each thread's reply box, kept while switching threads. */
  const [replies, setReplies] = useState<Record<string, string>>({});
  /** Photos waiting to go with each thread's reply. */
  const [trays, setTrays] = useState<Record<string, PendingPhoto[]>>({});
  const [sending, setSending] = useState(false);
  const [replyError, setReplyError] = useState<{ key: string; message: string } | null>(null);

  /**
   * Open a conversation at its newest message, the way every chat does.
   *
   * A callback ref rather than an effect: it runs when React attaches the
   * element, and keying it on the open thread means it fires once per
   * conversation instead of on every render — which would yank the view back
   * down while someone was scrolling up through the history.
   */
  const scrollToLatest = useCallback(
    (el: HTMLDivElement | null) => {
      if (el) el.scrollTop = el.scrollHeight;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openId],
  );

  const allThreads = state.threads ?? [];
  const accounts = [...new Set(allThreads.map((t) => t.account))];
  const threads = accountFilter
    ? allThreads.filter((t) => t.account === accountFilter)
    : allThreads;

  /**
   * What the poll already knows, so it can ask only about what moved.
   *
   * Held in a ref rather than read from state inside the timer: the interval
   * closes over its first render, and a stale map would have it re-fetching
   * every thread every minute — the exact cost the poll exists to avoid.
   */
  const known = useRef<Record<string, string>>({});
  const busyRef = useRef(false);

  // Written in an effect rather than during render, which React forbids: the
  // timer needs the latest values, and the interval closes over its first
  // render only.
  useEffect(() => {
    known.current = Object.fromEntries(allThreads.map((t) => [t.key, t.updatedTime]));
    busyRef.current = loading || working || sending;
  });

  /**
   * Fill in the conversations the server did not preload.
   *
   * Runs once the inbox is already on screen, so ten seconds of Instagram
   * latency happens while the list is being read rather than before it
   * appears. Anything opened before its turn is fetched by `select`, which is
   * why nothing here needs to block.
   */
  useEffect(() => {
    let cancelled = false;
    const missing = (initial.threads ?? [])
      .filter((t) => !(initial.messages ?? {})[t.key])
      .map((t) => ({ key: t.key, conversationId: t.conversationId, account: t.account }));
    if (missing.length === 0) return;

    loadMessages(missing).then((result) => {
      if (cancelled || !result.messages) return;
      // Merged under what is held: a thread opened while this was in flight
      // has already been fetched, and that copy is the newer one.
      setCache((prev) => ({ ...result.messages, ...prev }));
    });

    return () => { cancelled = true; };
  }, [initial]);

  /**
   * Whether new messages arrive as they happen (Meta's webhook, relayed by the
   * server) rather than being found by the minute check. Only true once a
   * real delivery has been seen: an open line with nothing configured on
   * Meta's side would otherwise read as live and slow the check for nothing.
   */
  const [live, setLive] = useState(false);
  const liveRef = useRef(false);
  const pollRef = useRef<() => void>(() => {});

  useEffect(() => {
    let running = false;
    let again = false;
    let last = Date.now();

    const tick = async () => {
      if (running) {
        // A nudge during a check: run once more after it, not in parallel.
        again = true;
        return;
      }
      // Skipped while the tab is in the background — nobody is reading it,
      // and the calls still count against the rate limit. Coming back to it
      // catches up (below).
      if (document.visibilityState !== "visible") return;
      if (busyRef.current) {
        // Mid-send or mid-save: try again shortly rather than drop a nudge
        // that would otherwise wait for the next scheduled check.
        setTimeout(() => pollRef.current(), 2_000);
        return;
      }

      running = true;
      last = Date.now();
      try {
        const next = await pollThreads(known.current);
        if (next.error || !next.threads) return;

        setState((prev) => ({ ...prev, ...next }));
        // Merged, not replaced: the poll only carries threads that moved, and
        // everything else is already held. Messages still awaiting
        // Instagram's confirmation are kept on top of what came back.
        if (next.messages && Object.keys(next.messages).length > 0) {
          setCache((prev) => {
            const merged = { ...prev };
            for (const [key, list] of Object.entries(next.messages!)) {
              const pending = (prev[key] ?? []).filter((m) => m.pending);
              merged[key] = [...list, ...pending];
            }
            return merged;
          });
        }
        setPolledAt(next.checkedAt ?? new Date().toISOString());
      } finally {
        running = false;
        if (again) {
          again = false;
          void tick();
        }
      }
    };
    pollRef.current = () => void tick();

    // Every minute without webhooks; every five with them, as a safety net
    // for a delivery Meta drops.
    const timer = setInterval(() => {
      if (Date.now() - last >= (liveRef.current ? 300_000 : 60_000)) void tick();
    }, 15_000);
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - last > 30_000) void tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const source = new EventSource("/api/instagram/events");
    const goLive = () => {
      liveRef.current = true;
      setLive(true);
    };
    source.addEventListener("hello", (e) => {
      try {
        if (JSON.parse((e as MessageEvent).data).lastEventAt) goLive();
      } catch {
        // A garbled greeting changes nothing; the minute check carries on.
      }
    });
    source.addEventListener("inbox", () => {
      goLive();
      pollRef.current();
    });
    // EventSource reconnects by itself; until it does, the check runs every
    // minute again.
    source.onerror = () => {
      liveRef.current = false;
      setLive(false);
    };
    return () => source.close();
  }, []);

  const open = threads.find((t) => t.key === openId) ?? null;
  const openDraft = draft && open && draft.threadId === open.key ? draft.value : null;

  async function select(thread: ThreadView) {
    setOpenId(thread.key);
    setPicked(true);
    setNote(null);
    // Already here: shown immediately, with no request and nothing to wait for.
    if (cache[thread.key]) return;

    setLoading(true);
    const result = await readThread(thread.conversationId, thread.account);
    setLoading(false);
    if (result.error || !result.messages) {
      setNote(result.error ?? "Razgovor nije dohvaćen.");
      return;
    }
    const messages = result.messages;
    setCache((prev) => ({ ...prev, [thread.key]: messages }));
  }

  /**
   * Send a reply, showing it in the thread at once.
   *
   * The message goes into the conversation as "šalje se…" the moment it is
   * sent, and the box empties. If Instagram refuses, it comes back out of the
   * thread and into the box with the reason, so nothing typed is lost. The
   * thread is read back afterwards in the background, for the stored copy.
   */
  async function reply(thread: ThreadView) {
    const key = thread.key;
    const text = (replies[key] ?? "").trim();
    const photos = trays[key] ?? [];
    if ((!text && photos.length === 0) || sending) return;

    setSending(true);
    setReplyError(null);
    setReplies((prev) => ({ ...prev, [key]: "" }));
    setTrays((prev) => ({ ...prev, [key]: [] }));

    const pendingBubble = (id: string, bubble: Partial<MessageView>) =>
      setCache((prev) => ({
        ...prev,
        [key]: [
          ...(prev[key] ?? []),
          { id, createdTime: new Date().toISOString(), text: "", fromUs: true, attachments: [], unsupported: false, pending: true, ...bubble },
        ],
      }));
    const confirm = (id: string, messageId?: string) =>
      setCache((prev) => ({
        ...prev,
        [key]: (prev[key] ?? []).map((m) => (m.id === id ? { ...m, id: messageId || id, pending: false } : m)),
      }));
    const drop = (id: string) =>
      setCache((prev) => ({ ...prev, [key]: (prev[key] ?? []).filter((m) => m.id !== id) }));
    const fail = (message: string, restoreText: string, restorePhotos: PendingPhoto[]) => {
      // Back into the box and the tray, so nothing chosen or typed is lost —
      // and only into an empty box, since anything typed since is newer.
      if (restoreText) {
        setReplies((prev) => ({ ...prev, [key]: prev[key]?.trim() ? prev[key] : restoreText }));
      }
      if (restorePhotos.length) setTrays((prev) => ({ ...prev, [key]: [...restorePhotos, ...(prev[key] ?? [])] }));
      setReplyError({ key, message });
      setSending(false);
    };

    let sentAny = false;

    // Text first, then the photos: "evo slike" reads before the picture.
    if (text) {
      const id = `local-${Date.now()}`;
      pendingBubble(id, { text });
      const result = await sendReply({ conversationId: thread.conversationId, account: thread.account, recipientId: thread.recipientId, text });
      if (result.error) {
        drop(id);
        fail(result.error, text, photos);
        return;
      }
      confirm(id, result.messageId);
      sentAny = true;
    }

    for (let i = 0; i < photos.length; i++) {
      const photo = photos[i];
      const id = `local-${Date.now()}-${i}`;
      const src = photoSrc(photo);
      pendingBubble(id, { attachments: [{ kind: "image", url: src, previewUrl: src, width: 0, height: 0 }] });

      const form = new FormData();
      form.set("conversationId", thread.conversationId);
      form.set("account", thread.account);
      form.set("recipientId", thread.recipientId);
      if (photo.kind === "quick") form.set("quickPhotoId", photo.photo.id);
      else form.set("photo", photo.file);

      const result = await sendPhoto(form);
      if (result.error) {
        drop(id);
        fail(result.error, "", photos.slice(i));
        break;
      }
      confirm(id, result.messageId);
      sentAny = true;
    }
    setSending(false);
    if (!sentAny) return;

    const at = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      threads: (prev.threads ?? [])
        .map((t) => (t.key === key ? { ...t, preview: text || "Slika", previewFromUs: true, updatedTime: at } : t))
        .sort((a, b) => b.updatedTime.localeCompare(a.updatedTime)),
    }));

    // The stored copy, without anyone waiting for it. Bubbles still awaiting
    // confirmation stay on top of what comes back.
    readThread(thread.conversationId, thread.account).then((fresh) => {
      const messages = fresh.messages;
      if (messages) {
        setCache((prev) => ({ ...prev, [key]: [...messages, ...(prev[key] ?? []).filter((m) => m.pending)] }));
      }
    });
  }

  async function refresh() {
    setLoading(true);
    const next = await listThreads();
    setLoading(false);
    setState(next);
    // Replaced rather than merged: a refresh is the point at which what is
    // held should stop being older than what the list says.
    setCache(next.messages ?? {});
    setChecks((n) => n + 1);
  }

  /**
   * Open an empty order beside the thread, immediately.
   *
   * Built from the messages already on screen rather than fetched: the
   * transcript is what the browser is rendering, so asking the server to read
   * the conversation back would be two seconds spent being told what is
   * already there.
   */
  function startDraft(thread: ThreadView) {
    setNote(null);
    setExtracted(false);
    setDraft({
      threadId: thread.key,
      value: {
        client: thread.who ? `@${thread.who}` : "Instagram",
        customerName: "",
        customerPhone: "",
        customerAddress: "",
        items: [],
        priceKm: null,
        note: transcript(cache[thread.key] ?? [], thread.who),
        location: LOCATION_FOR[thread.account] ?? "unknown",
        confidence: "low",
        discrepancies: [],
        unread: false,
      },
    });
  }

  /** Fill the open draft from the conversation, on request rather than by default. */
  async function readWithAi(thread: ThreadView) {
    setWorking(true);
    setNote(null);
    const result = await proposeOrder(thread.conversationId, thread.account);
    setWorking(false);
    if (!result.draft) {
      setNote(result.error ?? "Prepoznavanje nije uspjelo.");
      return;
    }
    const filled = result.draft;
    // The note is kept as it stands: it may have been edited by hand, and the
    // extractor read the same conversation either way.
    setDraft((prev) => ({
      threadId: thread.key,
      value: { ...filled, note: prev?.value.note ?? filled.note },
    }));
    setExtracted(!filled.unread);
  }

  async function save(thread: ThreadView) {
    if (!draft) return;
    setWorking(true);
    const result = await saveOrder({
      conversationId: thread.conversationId,
      accountUsername: thread.account,
      draft: draft.value,
      extracted,
    });
    setWorking(false);
    if (result.error) {
      setNote(result.error);
      return;
    }
    setNote(null);
    setDraft(null);
    const next = await listThreads();
    setState(next);
    setCache(next.messages ?? {});
  }

  if (state.needsAccount) {
    return (
      <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
        Nije povezan nijedan Instagram račun. Otvorite Postavke → Instagram.
      </p>
    );
  }

  if (state.noAccess) {
    return (
      <section className="rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/40">
        <h2 className="text-sm font-semibold text-amber-900 dark:text-amber-300">
          Instagram ne vraća nijedan razgovor
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-amber-900/90 dark:text-amber-300/90">
          Veza radi, ali popis je prazan. Provjerite da je aplikacija u Meti
          objavljena i da je na računu uključen pristup porukama pod{" "}
          <strong>Povezani alati</strong>.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button type="button" onClick={refresh} disabled={loading} className={secondary}>
            {loading ? "Provjeravam…" : "Provjeri ponovno"}
          </button>
          {checks > 0 && state.checkedAt && (
            <span className="text-xs text-amber-900/80 dark:text-amber-300/80">
              Provjereno u {formatDateTime(state.checkedAt)} — i dalje prazno.
            </span>
          )}
        </div>
      </section>
    );
  }

  if (state.error) {
    return (
      <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
        {state.error}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="text-sm text-stone-500 dark:text-stone-400">
          <span className="font-medium text-stone-700 tabular-nums dark:text-stone-300">
            {threads.length}
          </span>{" "}
          razgovora ·{" "}
          <span className="font-medium text-stone-700 tabular-nums dark:text-stone-300">
            {threads.filter((t) => !t.linked).length}
          </span>{" "}
          bez naloga
        </span>
        {accounts.length > 1 && (
          <span className="flex overflow-hidden rounded-md border border-stone-300 dark:border-stone-600">
            {["", ...accounts].map((name) => (
              <button
                key={name || "sve"}
                type="button"
                onClick={() => setAccountFilter(name)}
                aria-pressed={accountFilter === name}
                className={`px-2.5 py-1 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-inset ${
                  accountFilter === name
                    ? "bg-brass-600 font-medium text-white dark:bg-brass-400 dark:text-stone-900"
                    : "bg-white text-stone-500 hover:bg-stone-50 dark:bg-stone-900 dark:text-stone-400 dark:hover:bg-stone-800"
                }`}
              >
                {name || "Sve"}
              </button>
            ))}
          </span>
        )}
        <span className="ml-auto flex items-center gap-3">
          {live ? (
            <span
              className="flex items-center gap-1.5 text-xs text-stone-500 dark:text-stone-400"
              title="Nove poruke stižu čim ih Instagram javi."
            >
              <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden />
              uživo
            </span>
          ) : polledAt && (
            <span className="text-xs text-stone-400 dark:text-stone-500">
              osvježeno u {formatDateTime(polledAt)}
            </span>
          )}
          <button type="button" onClick={refresh} disabled={loading} className={secondary}>
            {loading ? "Osvježavam…" : "Osvježi"}
          </button>
        </span>
      </div>

      {note && (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-400">
          {note}
        </p>
      )}

      {/* One row on a phone, two columns from lg. The list keeps its own
          scroll so a long conversation cannot push it off the screen. */}
      <div
        className={`grid gap-3 ${
          openDraft
            ? "lg:grid-cols-[minmax(0,1fr)_minmax(280px,340px)] xl:grid-cols-[minmax(220px,280px)_minmax(0,1fr)_minmax(300px,340px)]"
            : "lg:grid-cols-[minmax(240px,320px)_minmax(0,1fr)]"
        }`}
      >
        <ul
          className={`max-h-[70vh] overflow-y-auto rounded-lg border border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-900 ${
            picked ? "hidden lg:block" : ""
          } ${openDraft ? "hidden xl:block" : ""}`}
        >
          {threads.map((thread) => {
            const active = thread.key === openId;
            return (
              <li key={thread.key}>
                <button
                  type="button"
                  onClick={() => select(thread)}
                  className={`flex w-full flex-col gap-0.5 border-b border-stone-100 px-3 py-2.5 text-left last:border-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-brass-600 focus-visible:ring-inset dark:border-stone-800 ${
                    active
                      ? "bg-brass-50 dark:bg-stone-800"
                      : "hover:bg-stone-50 dark:hover:bg-stone-800/60"
                  }`}
                >
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 truncate text-sm font-medium">
                      @{thread.who}
                    </span>
                    <span className="ml-auto shrink-0 text-[11px] whitespace-nowrap text-stone-400 tabular-nums dark:text-stone-500">
                      {timeAgo(thread.updatedTime)}
                    </span>
                  </span>
                  <span className="truncate text-xs text-stone-500 dark:text-stone-400">
                    {thread.previewFromUs && (
                      <span className="text-stone-400 dark:text-stone-500">Vi: </span>
                    )}
                    {thread.preview || "—"}
                  </span>
                  {thread.linked && (
                    <span className="text-[11px] text-brass-700 dark:text-brass-300">
                      nalog napravljen
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>

        <section
          className={`flex min-h-[50vh] flex-col rounded-lg border border-stone-200 bg-white dark:border-stone-700 dark:bg-stone-900 ${
            picked ? "" : "hidden lg:flex"
          }`}
        >
          {!open ? (
            <p className="m-auto p-6 text-center text-sm text-stone-500 dark:text-stone-400">
              Odaberite razgovor.
            </p>
          ) : (
            <>
              <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-stone-200 px-3 py-2.5 dark:border-stone-700">
                <button
                  type="button"
                  onClick={() => setPicked(false)}
                  className="text-sm text-brass-700 hover:underline lg:hidden dark:text-brass-300"
                >
                  ← Popis
                </button>
                <span className="font-medium">@{open.who}</span>
                <span className="text-xs text-stone-500 dark:text-stone-400">
                  {open.account}
                </span>

                {open.linked ? (
                  <span className="ml-auto flex items-center gap-3">
                    <span className="text-xs text-stone-500 dark:text-stone-400">
                      Nalog napravljen
                    </span>
                    {open.orderId && (
                      <Link
                        href={`/nalozi/${open.orderId}`}
                        className="text-sm text-brass-700 hover:underline dark:text-brass-300"
                      >
                        Otvori nalog
                      </Link>
                    )}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => startDraft(open)}
                    disabled={Boolean(openDraft)}
                    className={`${primary} ml-auto`}
                  >
                    Novi nalog
                  </button>
                )}
              </header>

              <div
                ref={scrollToLatest}
                className="flex min-h-0 max-h-[60vh] flex-1 flex-col gap-2 overflow-y-auto p-3"
              >
                {cache[open.key] ? (
                  cache[open.key].map((message) => (
                    <div
                      key={message.id}
                      className={`max-w-[80%] rounded-lg px-3 py-2 text-sm leading-relaxed whitespace-pre-line ${
                        message.fromUs
                          ? "self-end bg-brass-600 text-white dark:bg-brass-400 dark:text-stone-900"
                          : "self-start bg-stone-100 text-stone-800 dark:bg-stone-800 dark:text-stone-200"
                      }`}
                      title={message.pending ? "Šalje se…" : formatDateTime(message.createdTime)}
                      aria-busy={message.pending || undefined}
                    >
                      {message.text.trim() && <span className={message.pending ? "opacity-70" : undefined}>{message.text}</span>}
                      {message.pending && (
                        <span className="mt-0.5 block text-right text-[11px] opacity-70">šalje se…</span>
                      )}
                      {message.attachments.length > 0 && (
                        <span
                          className={`flex flex-wrap gap-1.5 ${
                            message.text.trim() ? "mt-1.5" : ""
                          }`}
                        >
                          {message.attachments.map((a, i) => (
                            <Attachment key={`${message.id}-${i}`} attachment={a} />
                          ))}
                        </span>
                      )}
                      {!message.text.trim() && message.attachments.length === 0 && (
                        <span className="italic opacity-70">
                          {message.unsupported
                            ? "vrsta poruke koju Instagram ne šalje kroz API"
                            : "prilog nije dostupan"}
                        </span>
                      )}
                    </div>
                  ))
                ) : (
                  <p className="m-auto text-sm text-stone-400 dark:text-stone-500">
                    {loading ? "Učitavam…" : "Razgovor nije dohvaćen."}
                  </p>
                )}
              </div>

              {cache[open.key] && (
                <ReplyBox
                  messages={cache[open.key]}
                  quickReplies={quickReplies}
                  quickPhotos={quickPhotos}
                  value={replies[open.key] ?? ""}
                  onChange={(value) => setReplies((prev) => ({ ...prev, [open.key]: value }))}
                  photos={trays[open.key] ?? []}
                  onPhotosChange={(next) => setTrays((prev) => ({ ...prev, [open.key]: next }))}
                  onSend={() => reply(open)}
                  sending={sending}
                  error={replyError?.key === open.key ? replyError.message : null}
                />
              )}
            </>
          )}
        </section>

        {openDraft && open && (
          <OrderDraftPane
            draft={openDraft}
            saving={working}
            onChange={(value) => setDraft({ threadId: open.key, value })}
            onSave={() => save(open)}
            onCancel={() => setDraft(null)}
            onReadWithAi={() => readWithAi(open)}
          />
        )}
      </div>
    </div>
  );
}

/**
 * One attachment inside a bubble.
 *
 * Rendered unoptimised on purpose. These urls are signed and expire, so a
 * cached or resized copy outlives its signature and then serves a 403 to
 * everyone who opens the thread afterwards — the picture would work today and
 * be broken next week, which is worse than not showing it.
 */
function Attachment({ attachment }: { attachment: IgAttachment }) {
  // A shared reel has a link and no preview of its own. Falling back to that
  // link as the image source renders the reel's HTML page into an <img>,
  // which draws a broken frame — so a share without a picture becomes a link.
  const src =
    attachment.previewUrl || (attachment.kind === "image" ? attachment.url : "");

  if ((attachment.kind === "image" || attachment.kind === "share") && src) {
    return (
      <a
        href={attachment.url}
        target="_blank"
        rel="noreferrer"
        className="block overflow-hidden rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
      >
        <Image
          src={src}
          alt={attachment.kind === "share" ? "Podijeljena objava" : "Slika iz poruke"}
          width={attachment.width || 400}
          height={attachment.height || 400}
          unoptimized
          className="max-h-60 w-auto max-w-[220px] rounded-md object-cover"
        />
      </a>
    );
  }

  const label =
    attachment.kind === "video" ? "Video" :
    attachment.kind === "share" ? "Podijeljena objava" : "Privitak";

  return (
    <a
      href={attachment.url}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1.5 rounded-md bg-black/10 px-2 py-1 text-xs underline dark:bg-white/10"
    >
      {label}
    </a>
  );
}

/**
 * Which channel an account's orders belong to.
 *
 * Mirrors `locationForAccount` on the server, which cannot be imported here:
 * it lives beside the file-backed link store and would pull `node:fs` into the
 * browser bundle.
 */
const LOCATION_FOR: Record<string, OrderDraft["location"]> = {
  "graver.elite": "graver_elite",
  graver_elite: "graver_elite",
  daske_za_rezanje: "daske_za_rezanje",
};
