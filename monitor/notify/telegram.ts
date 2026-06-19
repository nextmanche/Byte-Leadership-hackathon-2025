import type { Config } from "../config";
import { log } from "../logger";

/**
 * Send a Telegram message via the Bot API. Plain text (no parse_mode) so raw URLs
 * auto-link and we never have to escape Markdown. Returns true on success.
 */
export async function sendTelegram(config: Config, text: string): Promise<boolean> {
  if (!config.TELEGRAM_BOT_TOKEN || !config.TELEGRAM_CHAT_ID) {
    log.warn("Telegram not configured; skipping.");
    return false;
  }
  try {
    const res = await fetch(
      `https://api.telegram.org/bot${config.TELEGRAM_BOT_TOKEN}/sendMessage`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: config.TELEGRAM_CHAT_ID,
          text,
          disable_web_page_preview: false,
        }),
      }
    );
    if (!res.ok) {
      log.error({ status: res.status, body: await res.text() }, "Telegram send failed");
      return false;
    }
    return true;
  } catch (err) {
    log.error({ err: String(err) }, "Telegram send threw");
    return false;
  }
}
