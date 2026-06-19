import type { Page } from "playwright";
import type { Config } from "./config";
import type { Match } from "./types";
import { log } from "./logger";

// Guard: never click anything that could submit a purchase or payment.
const PAYMENT_WORDS = /pay|checkout|purchase|confirm order|place order|buy now|complete/i;
const ADD_WORDS = /add to (cart|basket)|select seats?|best available|reserve|continue/i;

/**
 * Best-effort: in the session the user already opened, navigate to the available
 * match and try to hold `WANT_QTY` seats in the cart so the seat is locked while
 * the user comes to pay. It deliberately STOPS before any payment step.
 *
 * Selectors are broad on purpose — refine them once you can see the real portal DOM.
 * Returns true if it believes a seat was added to the cart.
 */
export async function stageCart(page: Page, match: Match, config: Config): Promise<boolean> {
  if (!config.ENABLE_AUTOCART) return false;
  try {
    if (match.url) {
      await page.goto(match.url, { waitUntil: "domcontentloaded" }).catch(() => {});
    }

    // Try to set a quantity selector to the desired number, if one exists.
    const qty = page.locator('select[name*="qty" i], select[name*="quantity" i]').first();
    if (await qty.count()) {
      await qty.selectOption(String(config.WANT_QTY)).catch(() => {});
    }

    // Click an "add / select / best available" control, but never a payment control.
    const buttons = page.locator('button, a[role="button"], input[type="submit"]');
    const count = await buttons.count();
    for (let i = 0; i < Math.min(count, 40); i++) {
      const btn = buttons.nth(i);
      const label = ((await btn.innerText().catch(() => "")) || (await btn.getAttribute("value").catch(() => "")) || "").trim();
      if (!label || PAYMENT_WORDS.test(label)) continue;
      if (ADD_WORDS.test(label)) {
        log.info({ label }, "autocart: clicking add-to-cart control");
        await btn.click({ timeout: 5000 }).catch(() => {});
        await page.waitForTimeout(1500);
        return true;
      }
    }
    log.warn("autocart: no add-to-cart control found; leaving the page for the user");
    return false;
  } catch (err) {
    log.error({ err: String(err) }, "autocart failed");
    return false;
  }
}
