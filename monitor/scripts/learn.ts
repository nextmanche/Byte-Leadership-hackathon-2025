import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { loadConfig } from "../config";
import { log } from "../logger";
import { launchSession, closeSession } from "../browser";
import { attachLearner, saveLearnedEndpoint } from "../learn";

/**
 * Interactive endpoint discovery. You drive the browser through login + queue and
 * open the match-availability view; this records the JSON calls the portal makes
 * and lets you pick which one to replay during monitoring.
 */
async function main(): Promise<void> {
  const config = loadConfig();
  const session = await launchSession(config);
  const learner = attachLearner(session.page);
  const rl = readline.createInterface({ input: stdin, output: stdout });

  console.log(`
────────────────────────────────────────────────────────────────────────
LEARN MODE — capturing the availability endpoint
1. In the browser window: log in, clear the captcha + waiting room.
2. Open the page that lists matches / availability and let it load.
3. Click around a little so the inventory request actually fires.
4. Come back here and press Enter to rank what was captured.
────────────────────────────────────────────────────────────────────────
`);
  await rl.question("Press Enter once you're viewing availability… ");

  const candidates = learner.getCandidates();
  learner.stop();

  if (candidates.length === 0) {
    console.log("\nNo JSON inventory-like calls were captured. Make sure you reached the");
    console.log("availability view, then run `npm run monitor:learn` again.\n");
    rl.close();
    await closeSession(session);
    process.exit(1);
  }

  console.log("\nTop candidate endpoints (best first):\n");
  candidates.slice(0, 10).forEach((c, i) => {
    console.log(`  [${i}] score=${c.score} ${c.method} ${c.url}`);
    console.log(`       matched: ${c.matchedKeys.join(", ") || "(none)"}`);
  });

  const answer = (await rl.question("\nSave which candidate? [0]: ")).trim();
  rl.close();
  const idx = answer === "" ? 0 : Number(answer);
  const chosen = candidates[idx];
  if (!chosen) {
    console.log("Invalid selection; nothing saved.");
    await closeSession(session);
    process.exit(1);
  }

  const saved = await saveLearnedEndpoint(chosen);
  log.info({ url: saved.url, reason: saved.reason }, "saved learned endpoint");
  console.log(`\nSaved → monitor/state/learnedEndpoint.json\nNow run: npm run monitor\n`);

  await closeSession(session);
  process.exit(0);
}

main().catch((err) => {
  log.error({ err: String(err) }, "learn mode failed");
  process.exit(1);
});
