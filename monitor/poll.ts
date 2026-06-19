import crypto from "node:crypto";
import type { BrowserContext, Page } from "playwright";
import type { Config } from "./config";
import type { LearnedEndpoint, Match } from "./types";
import { parseRound } from "./classify";
import { log } from "./logger";

export type PollResult =
  | { ok: true; matches: Match[]; source: "api" | "dom" }
  | { ok: false; reason: "stale_session" | "blocked" | "no_endpoint" | "parse_failed" };

// ---------------------------------------------------------------------------
// Field extraction helpers. The exact JSON shape from FIFA's shop is unknown
// until learn mode captures it, so we read fields by trying common aliases.
// After your first real capture, tighten `normalizeItem` to the actual shape.
// ---------------------------------------------------------------------------

function lc(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) out[k.toLowerCase()] = v;
  return out;
}

function pick(obj: Record<string, unknown>, aliases: string[]): unknown {
  const low = lc(obj);
  for (const a of aliases) if (a.toLowerCase() in low) return low[a.toLowerCase()];
  return undefined;
}

function asString(v: unknown): string | undefined {
  if (typeof v === "string") return v;
  if (typeof v === "number") return String(v);
  return undefined;
}

function asNumber(v: unknown): number | undefined {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number(v.replace(/[^0-9.]/g, ""));
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

function teamNames(v: unknown): string[] {
  if (Array.isArray(v)) {
    return v
      .map((t) => (typeof t === "string" ? t : asString((t as Record<string, unknown>)?.name)))
      .filter((s): s is string => !!s);
  }
  return [];
}

/** Find the most inventory-like array anywhere in the payload. */
function findItemArray(json: unknown, depth = 0): Record<string, unknown>[] {
  if (depth > 6 || json === null || typeof json !== "object") return [];
  if (Array.isArray(json)) {
    const objs = json.filter((x) => x && typeof x === "object" && !Array.isArray(x));
    return objs as Record<string, unknown>[];
  }
  let best: Record<string, unknown>[] = [];
  for (const v of Object.values(json as Record<string, unknown>)) {
    const found = findItemArray(v, depth + 1);
    if (found.length > best.length) best = found;
  }
  return best;
}

function stableId(raw: Record<string, unknown>, name: string, date?: string): string {
  const explicit = asString(pick(raw, ["id", "matchId", "eventId", "performanceId", "code", "sku"]));
  if (explicit) return explicit;
  return crypto.createHash("sha1").update(`${name}|${date ?? ""}`).digest("hex").slice(0, 12);
}

function normalizeItem(raw: Record<string, unknown>, config: Config): Match | null {
  const home = asString(pick(raw, ["home", "homeTeam", "team1"]));
  const away = asString(pick(raw, ["away", "awayTeam", "team2"]));
  let teams = teamNames(pick(raw, ["teams", "competitors", "participants"]));
  if (teams.length === 0 && (home || away)) teams = [home, away].filter((s): s is string => !!s);

  const name =
    asString(pick(raw, ["name", "title", "label", "matchName", "eventName", "description"])) ??
    (teams.length ? teams.join(" vs ") : undefined) ??
    asString(pick(raw, ["round", "stage", "phase"]));
  if (!name) return null;

  const date = asString(pick(raw, ["date", "dateIso", "kickoff", "startDate", "startTime", "dateTime"]));
  const qty = asNumber(
    pick(raw, ["availableSeats", "availableQty", "availableCount", "seatsAvailable", "remaining", "quantity", "stock"])
  );
  const availFlag = pick(raw, ["available", "isAvailable", "hasAvailability", "inStock", "status"]);
  const flagAvailable =
    availFlag === true ||
    (typeof availFlag === "string" && /^(true|available|on_sale|onsale|in_stock)$/i.test(availFlag));

  const available = qty !== undefined ? qty >= config.WANT_QTY : flagAvailable;

  return {
    id: stableId(raw, name, date),
    name,
    round: parseRound(asString(pick(raw, ["round", "stage", "phase", "category", "roundName"])) ?? name),
    teams,
    dateIso: date,
    venue: asString(pick(raw, ["venue", "stadium", "location", "city"])),
    available,
    availableQty: qty,
    minPrice: asNumber(pick(raw, ["minPrice", "fromPrice", "lowestPrice", "price", "amount"])),
    currency: asString(pick(raw, ["currency", "currencyCode"])),
    url: asString(pick(raw, ["url", "link", "href", "deepLink"])),
  };
}

export function normalizeMatches(json: unknown, config: Config): Match[] {
  return findItemArray(json)
    .map((item) => normalizeItem(item, config))
    .filter((m): m is Match => m !== null);
}

/** Replay the learned endpoint using the browser context's cookies. */
export async function pollApi(
  context: BrowserContext,
  endpoint: LearnedEndpoint,
  config: Config
): Promise<PollResult> {
  try {
    const res = await context.request.fetch(endpoint.url, {
      method: endpoint.method,
      headers: endpoint.headers,
      data: endpoint.postData,
      timeout: 15_000,
    });
    if (res.status() === 401 || res.status() === 403) return { ok: false, reason: "stale_session" };
    if (res.status() === 429 || res.status() >= 500) return { ok: false, reason: "blocked" };

    const json = await res.json().catch(() => undefined);
    if (json === undefined) return { ok: false, reason: "parse_failed" };

    return { ok: true, matches: normalizeMatches(json, config), source: "api" };
  } catch (err) {
    log.warn({ err: String(err) }, "pollApi failed");
    return { ok: false, reason: "blocked" };
  }
}

/**
 * Fallback: read whatever match cards are rendered in the live portal tab. Highly
 * site-specific; selectors are intentionally broad and meant to be refined once
 * you can see the real DOM. Returns [] rather than throwing if nothing matches.
 */
export async function scrapeDom(page: Page, config: Config): Promise<Match[]> {
  const raw = await page
    .evaluate(() => {
      const cards = Array.from(
        document.querySelectorAll(
          '[class*="match" i], [class*="event" i], [data-testid*="match" i], [class*="product" i]'
        )
      );
      return cards.slice(0, 200).map((el) => {
        const text = (el as HTMLElement).innerText ?? "";
        const link = el.querySelector("a")?.getAttribute("href") ?? undefined;
        const soldOut = /sold out|unavailable|not available/i.test(text);
        return { text: text.trim(), link, soldOut };
      });
    })
    .catch(() => [] as { text: string; link?: string; soldOut: boolean }[]);

  void config; // qty filtering happens upstream; kept for signature symmetry with pollApi
  const byId = new Map<string, Match>();
  for (const r of raw) {
    if (r.text.length === 0) continue;
    const name = r.text.split("\n")[0]?.slice(0, 120) ?? r.text.slice(0, 120);
    const id = crypto.createHash("sha1").update(name).digest("hex").slice(0, 12);
    if (byId.has(id)) continue;
    byId.set(id, {
      id,
      name,
      round: parseRound(r.text),
      teams: [],
      available: !r.soldOut,
      url: r.link,
    });
  }
  return [...byId.values()];
}
