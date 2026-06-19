import type { Page, Response } from "playwright";
import type { LearnedEndpoint } from "./types";
import { writeJson } from "./store";
import { log } from "./logger";

/** Keys whose presence in a JSON response suggests it carries ticket/availability data. */
const SIGNAL_KEYS = [
  "availability",
  "available",
  "availableseats",
  "seats",
  "seat",
  "tickets",
  "ticket",
  "matches",
  "match",
  "events",
  "event",
  "fixtures",
  "price",
  "prices",
  "quantity",
  "remaining",
  "inventory",
  "stock",
  "stadium",
  "venue",
  "round",
  "kickoff",
  "competitors",
  "performance",
  "offer",
];

/** Request headers worth replaying. Cookies ride along via the browser context, so we drop them. */
const REPLAY_HEADER_ALLOW = /^(authorization|content-type|accept|x-|csrf|token)/i;

export interface Candidate {
  url: string;
  method: string;
  headers: Record<string, string>;
  postData?: string;
  score: number;
  matchedKeys: string[];
}

function collectKeys(value: unknown, out: Set<string>, depth = 0): void {
  if (depth > 6 || value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value.slice(0, 20)) collectKeys(item, out, depth + 1);
    return;
  }
  for (const [k, v] of Object.entries(value)) {
    out.add(k.toLowerCase());
    collectKeys(v, out, depth + 1);
  }
}

function scoreJson(json: unknown): { score: number; matchedKeys: string[] } {
  const keys = new Set<string>();
  collectKeys(json, keys);
  const matchedKeys = SIGNAL_KEYS.filter((sig) => keys.has(sig));
  let score = matchedKeys.length;
  // Bonus: a top-level array (or an object wrapping an array) reads like an inventory list.
  if (Array.isArray(json) && json.length > 0) score += 2;
  else if (json && typeof json === "object") {
    const arrays = Object.values(json as Record<string, unknown>).filter(Array.isArray);
    if (arrays.some((a) => a.length > 0)) score += 1;
  }
  return { score, matchedKeys };
}

function replayHeaders(raw: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k.toLowerCase() === "cookie") continue;
    if (REPLAY_HEADER_ALLOW.test(k)) out[k] = v;
  }
  return out;
}

/**
 * Attach a listener that records JSON XHR/fetch responses and scores how likely
 * each is to be the inventory endpoint. Call `stop()` to detach and read the
 * ranked candidates.
 */
export function attachLearner(page: Page) {
  const candidates = new Map<string, Candidate>();

  const handler = async (response: Response) => {
    try {
      const req = response.request();
      const type = req.resourceType();
      if (type !== "xhr" && type !== "fetch") return;
      const ct = (response.headers()["content-type"] ?? "").toLowerCase();
      if (!ct.includes("json")) return;

      const json = await response.json().catch(() => undefined);
      if (json === undefined) return;

      const { score, matchedKeys } = scoreJson(json);
      if (score < 2) return; // ignore obvious noise (auth pings, telemetry, etc.)

      const url = response.url();
      const key = `${req.method()} ${url.split("?")[0]}`;
      const existing = candidates.get(key);
      if (!existing || score > existing.score) {
        candidates.set(key, {
          url,
          method: req.method(),
          headers: replayHeaders(req.headers()),
          postData: req.postData() ?? undefined,
          score,
          matchedKeys,
        });
        log.debug({ key, score, matchedKeys }, "learner: candidate updated");
      }
    } catch {
      // Best-effort sniffing; never let a bad response break capture.
    }
  };

  page.on("response", handler);

  return {
    getCandidates(): Candidate[] {
      return [...candidates.values()].sort((a, b) => b.score - a.score);
    },
    stop() {
      page.off("response", handler);
    },
  };
}

/** Persist the winning candidate so the poller can replay it. */
export async function saveLearnedEndpoint(best: Candidate): Promise<LearnedEndpoint> {
  const endpoint: LearnedEndpoint = {
    url: best.url,
    method: best.method,
    headers: best.headers,
    postData: best.postData,
    learnedAt: new Date().toISOString(),
    reason: `score=${best.score}; matched=${best.matchedKeys.join(",")}`,
  };
  await writeJson("learnedEndpoint.json", endpoint);
  return endpoint;
}
