import { loadConfig } from "./config";
import { log } from "./logger";
import { launchSession, detectGate, closeSession, type Session } from "./browser";
import { readJson, writeJson } from "./store";
import type { LearnedEndpoint, Snapshot } from "./types";
import { pollApi, scrapeDom } from "./poll";
import { detectChanges } from "./diff";
import { notify, notifyPrompt } from "./notify";
import { stageCart } from "./autocart";
import { fillOtpIfPrompted } from "./otp";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const jitter = (min: number, max: number) => Math.floor(min + Math.random() * (max - min));

async function main(): Promise<void> {
  const config = loadConfig();
  const endpoint = await readJson<LearnedEndpoint>("learnedEndpoint.json");
  if (!endpoint) {
    log.error("No learned endpoint yet. Run `npm run monitor:learn` first to capture it.");
    process.exit(1);
  }

  const session: Session = await launchSession(config);
  let running = true;
  const stop = async () => {
    running = false;
    await closeSession(session);
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  let lastPromptAt = 0;
  let consecutiveEmptyApi = 0;
  await notifyPrompt(config, "FIFA ticket monitor started. Watching for availability…").catch(() => {});

  while (running) {
    try {
      // Keep the session alive: auto-fill OTP whenever the portal asks for it.
      await fillOtpIfPrompted(session.page, config).catch(() => {});

      const gate = await detectGate(session.page);
      if (gate !== "portal" && gate !== "unknown") {
        // We never bypass gates. Nudge the human (at most every 5 min) and wait.
        if (Date.now() - lastPromptAt > 5 * 60_000) {
          lastPromptAt = Date.now();
          await notifyPrompt(
            config,
            `Action needed: you're at the "${gate}" step. Please clear it in the open browser window so monitoring can resume.`
          );
        }
        await sleep(15_000);
        continue;
      }

      const result = await pollApi(session.context, endpoint, config);

      let matches = result.ok ? result.matches : [];
      if (result.ok && matches.length === 0) {
        consecutiveEmptyApi++;
        // API returned nothing useful a few times — try reading the rendered page instead.
        if (consecutiveEmptyApi >= 3) matches = await scrapeDom(session.page, config);
      } else {
        consecutiveEmptyApi = 0;
      }

      if (!result.ok) {
        if (result.reason === "stale_session") {
          if (Date.now() - lastPromptAt > 5 * 60_000) {
            lastPromptAt = Date.now();
            await notifyPrompt(config, "Session expired. Please re-enter the portal in the open window.");
          }
        } else {
          log.warn({ reason: result.reason }, "poll not ok; backing off");
        }
        await sleep(jitter(config.POLL_MIN_MS, config.POLL_MAX_MS));
        continue;
      }

      const current: Snapshot = { takenAt: new Date().toISOString(), matches };
      const previous = await readJson<Snapshot>("lastSnapshot.json");
      const events = detectChanges(previous, current, config);

      if (events.length > 0) {
        await notify(config, events);
        // Stage the cart for the single most important new tier-A opening.
        const topA = events.find((e) => e.tier === "A" && e.kind === "new_availability");
        if (topA && config.ENABLE_AUTOCART) {
          const staged = await stageCart(session.page, topA.match, config);
          if (staged) {
            await notifyPrompt(config, `Held ${config.WANT_QTY} seats for "${topA.match.name}" in the cart — come pay now!`);
          }
        }
      }

      await writeJson("lastSnapshot.json", current);
      log.info({ matches: matches.length, alerts: events.length, source: result.source }, "poll done");
    } catch (err) {
      log.error({ err: String(err) }, "loop iteration failed");
    }

    await sleep(jitter(config.POLL_MIN_MS, config.POLL_MAX_MS));
  }
}

main().catch((err) => {
  log.error({ err: String(err) }, "monitor crashed");
  process.exit(1);
});
