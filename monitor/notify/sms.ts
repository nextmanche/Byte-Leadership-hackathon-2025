import twilio from "twilio";
import type { Config } from "../config";
import { log } from "../logger";

/** Send an SMS via Twilio. Used only for tier-A "drop everything" alerts. */
export async function sendSms(config: Config, text: string): Promise<boolean> {
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM, TWILIO_TO } = config;
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_FROM || !TWILIO_TO) {
    log.warn("Twilio not configured; skipping SMS.");
    return false;
  }
  try {
    const client = twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN);
    // SMS has tight length limits; keep it short and link-free if needed.
    await client.messages.create({ from: TWILIO_FROM, to: TWILIO_TO, body: text.slice(0, 480) });
    return true;
  } catch (err) {
    log.error({ err: String(err) }, "Twilio send failed");
    return false;
  }
}
