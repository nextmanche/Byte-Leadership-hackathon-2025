import type { AlertEvent, Match, Snapshot, Tier } from "./types";
import type { Config } from "./config";
import { classify } from "./classify";

function indexById(snapshot: Snapshot | null): Map<string, Match> {
  const map = new Map<string, Match>();
  for (const m of snapshot?.matches ?? []) map.set(m.id, m);
  return map;
}

/**
 * Compare the previous snapshot to the current one and return only the changes
 * worth alerting on: a match that went from unavailable -> available, or whose
 * purchasable quantity increased. Because `previous` is the prior poll's result,
 * a match that stays available across polls produces no event (natural dedupe).
 */
export function detectChanges(
  previous: Snapshot | null,
  current: Snapshot,
  config: Config
): AlertEvent[] {
  const prev = indexById(previous);
  const events: AlertEvent[] = [];

  for (const match of current.matches) {
    const tier: Tier = classify(match, config);
    if (tier === "ignore") continue;

    const before = prev.get(match.id);
    const wasAvailable = before?.available ?? false;
    const prevQty = before?.availableQty;
    const curQty = match.availableQty;

    if (!wasAvailable) {
      events.push({ match, tier, kind: "new_availability" });
      continue;
    }

    // Already available last poll: only re-alert if more seats opened up.
    if (curQty !== undefined && prevQty !== undefined && curQty > prevQty) {
      events.push({ match, tier, kind: "qty_increase", previousQty: prevQty });
    }
  }

  return events;
}
