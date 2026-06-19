import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type BrowserContext, type Page } from "playwright";
import type { Config } from "./config";
import { log } from "./logger";

const here = path.dirname(fileURLToPath(import.meta.url));
const PROFILE_DIR = path.join(here, ".browser-profile");

export interface Session {
  context: BrowserContext;
  page: Page;
}

/**
 * Launch a headed Chromium with a persistent profile so the user's FIFA login,
 * cookies, and queue progress survive across runs. We launch headed on purpose:
 * the human passes captcha + the Queue-it waiting room in this very window. We
 * never drive those gates ourselves.
 */
export async function launchSession(config: Config): Promise<Session> {
  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    headless: false,
    viewport: { width: 1280, height: 900 },
    // Use the real Chrome channel when present; it trips anti-bot far less than bundled Chromium.
    channel: process.env.CHROME_CHANNEL || undefined,
  });
  const page = context.pages()[0] ?? (await context.newPage());
  await page.goto(config.TICKET_URL, { waitUntil: "domcontentloaded" }).catch((err) => {
    log.warn({ err: String(err) }, "Initial navigation failed; the page may need a manual nudge.");
  });
  return { context, page };
}

export type GateState = "portal" | "queue" | "captcha" | "login" | "unknown";

/**
 * Heuristically detect which gate (if any) the page is currently sitting behind.
 * Used only to decide whether to poll or to ask the human to take over — never to
 * bypass anything.
 */
export async function detectGate(page: Page): Promise<GateState> {
  const url = page.url();
  if (/queue-it\.net/i.test(url)) return "queue";

  const markers = await page
    .evaluate(() => {
      const has = (sel: string) => !!document.querySelector(sel);
      const bodyText = document.body?.innerText?.toLowerCase() ?? "";
      return {
        queue:
          has('[id*="queueit" i]') ||
          has('iframe[src*="queue-it.net" i]') ||
          /waiting room|you are now in line|your place in (the )?queue/.test(bodyText),
        captcha:
          has('iframe[src*="hcaptcha" i]') ||
          has('iframe[src*="recaptcha" i]') ||
          has(".g-recaptcha, .h-captcha"),
        login:
          has('input[type="password"]') ||
          /sign in|log in|create an account/.test(bodyText),
      };
    })
    .catch(() => ({ queue: false, captcha: false, login: false }));

  if (markers.queue) return "queue";
  if (markers.captcha) return "captcha";
  if (markers.login) return "login";
  // Anything else we treat as "probably inside the portal".
  return /\/secured\//.test(url) ? "portal" : "unknown";
}

export async function closeSession(session: Session): Promise<void> {
  await session.context.close().catch(() => {});
}
