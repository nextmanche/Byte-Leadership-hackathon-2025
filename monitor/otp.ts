import type { Page } from "playwright";
import type { Config } from "./config";
import { getLatestOtp } from "./gmail";
import { log } from "./logger";

const OTP_INPUT = 'input[autocomplete="one-time-code"], input[name*="otp" i], input[name*="code" i], input[inputmode="numeric"]';

/** Is the live page asking for an email OTP right now? */
export async function isOtpPrompted(page: Page): Promise<boolean> {
  const byInput = await page.locator(OTP_INPUT).count().catch(() => 0);
  if (byInput > 0) return true;
  const text = (await page.evaluate(() => document.body?.innerText ?? "").catch(() => "")).toLowerCase();
  return /one[- ]time (code|password)|verification code|enter the code|code we (just )?sent/.test(text);
}

/**
 * If the page is prompting for an OTP, read the latest code from Gmail and fill it.
 * Retries briefly so we don't miss the email by a second. Does not submit payment.
 */
export async function fillOtpIfPrompted(page: Page, config: Config): Promise<boolean> {
  if (!(await isOtpPrompted(page))) return false;

  let code: string | null = null;
  for (let attempt = 0; attempt < 6 && !code; attempt++) {
    code = await getLatestOtp(config).catch((err) => {
      log.warn({ err: String(err) }, "OTP lookup failed");
      return null;
    });
    if (!code) await page.waitForTimeout(5000);
  }
  if (!code) {
    log.warn("OTP prompted but no code found in Gmail yet");
    return false;
  }

  const inputs = page.locator(OTP_INPUT);
  const n = await inputs.count();
  if (n >= code.length) {
    // Per-digit boxes: type one character into each.
    for (let i = 0; i < code.length; i++) await inputs.nth(i).fill(code[i]).catch(() => {});
  } else if (n >= 1) {
    await inputs.first().fill(code).catch(() => {});
  }
  log.info("OTP filled into the live session");
  return true;
}
