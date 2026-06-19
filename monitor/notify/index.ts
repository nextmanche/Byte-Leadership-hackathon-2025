import type { Config } from "../config";
import type { AlertEvent, Match } from "../types";
import { log } from "../logger";
import { sendTelegram } from "./telegram";
import { sendSms } from "./sms";

function priceLabel(m: Match): string {
  if (m.minPrice === undefined) return "";
  return ` — from ${m.currency ?? ""}${m.minPrice}`.trimEnd();
}

function qtyLabel(m: Match): string {
  return m.availableQty !== undefined ? ` (${m.availableQty} seats)` : "";
}

export function formatAlert(event: AlertEvent, config: Config): string {
  const m = event.match;
  const head = event.tier === "A" ? "🚨 CAN'T-MISS TICKETS" : "🎟️ Tickets available";
  const verb = event.kind === "qty_increase" ? "More seats opened" : "Now available";
  const lines = [
    `${head}`,
    `${verb}: ${m.name}${qtyLabel(m)}${priceLabel(m)}`,
    m.teams.length ? `Teams: ${m.teams.join(" vs ")}` : "",
    m.dateIso ? `When: ${m.dateIso}` : "",
    m.venue ? `Where: ${m.venue}` : "",
    `Buy ${config.WANT_QTY}: ${m.url ?? config.TICKET_URL}`,
  ];
  return lines.filter(Boolean).join("\n");
}

/**
 * Route alerts by tier: tier A goes to Telegram + SMS (loud), tier B to Telegram only.
 * Returns the number of events delivered to at least one channel.
 */
export async function notify(config: Config, events: AlertEvent[]): Promise<number> {
  let delivered = 0;
  for (const event of events) {
    const text = formatAlert(event, config);
    const results: boolean[] = [];
    results.push(await sendTelegram(config, text));
    if (event.tier === "A") results.push(await sendSms(config, text));
    if (results.some(Boolean)) delivered++;
    log.info({ match: event.match.name, tier: event.tier, kind: event.kind }, "alert sent");
  }
  return delivered;
}

/** Operational nudge (e.g. "log in / clear the queue", "session expired"). Telegram only. */
export async function notifyPrompt(config: Config, text: string): Promise<void> {
  await sendTelegram(config, `⚠️ ${text}`);
}
