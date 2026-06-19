import { loadConfig } from "../config";
import { notify } from "../notify";
import type { AlertEvent } from "../types";

/** Send a sample tier-A alert to verify Telegram + SMS wiring end to end. */
async function main(): Promise<void> {
  const config = loadConfig();
  const event: AlertEvent = {
    tier: "A",
    kind: "new_availability",
    match: {
      id: "test",
      name: "TEST — Round of 16",
      round: "round_of_16",
      teams: ["England", "TBD"],
      dateIso: "2026-06-28T16:00:00-05:00",
      venue: "Test Stadium",
      available: true,
      availableQty: 2,
      minPrice: 215,
      currency: "$",
      url: config.TICKET_URL,
    },
  };
  const delivered = await notify(config, [event]);
  console.log(`Delivered ${delivered}/1 test alert(s). Check Telegram and your phone.`);
  process.exit(0);
}

main().catch((err) => {
  console.error("test-alert failed:", err);
  process.exit(1);
});
