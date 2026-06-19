import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";
import type { Round } from "./types";

const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(here, ".env") });

const EnvSchema = z.object({
  // The portal entry point the user passes captcha/queue on.
  TICKET_URL: z.string().url().default("https://fwc26-shop-usd.tickets.fifa.com/secured/content"),

  // Polling cadence (ms). Jitter is applied between MIN and MAX to look human and stay polite.
  POLL_MIN_MS: z.coerce.number().int().positive().default(20_000),
  POLL_MAX_MS: z.coerce.number().int().positive().default(60_000),

  // How many tickets we want, and whether seats must be adjacent.
  WANT_QTY: z.coerce.number().int().positive().default(2),
  REQUIRE_ADJACENT: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),

  // Comma-separated team keywords that make a match "can't-miss" (tier A).
  TEAMS_CANT_MISS: z.string().default("England"),

  // Turn the cart-staging assist on/off. Off keeps the tool purely watch+alert.
  ENABLE_AUTOCART: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),

  // Notifications.
  TELEGRAM_BOT_TOKEN: z.string().optional(),
  TELEGRAM_CHAT_ID: z.string().optional(),
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_FROM: z.string().optional(),
  TWILIO_TO: z.string().optional(),

  // Gmail OTP reader.
  GMAIL_OTP_FROM: z.string().default("fifa.com"),
  GMAIL_OTP_MAX_AGE_SEC: z.coerce.number().int().positive().default(300),

  LOG_LEVEL: z.string().default("info"),
});

export type Env = z.infer<typeof EnvSchema>;

/** Rounds that, if available at all, are "drop everything" (tier A). */
export const CANT_MISS_ROUNDS: ReadonlySet<Round> = new Set<Round>([
  "round_of_32",
  "round_of_16",
  "quarter_final",
  "semi_final",
  "final",
]);

export interface Config extends Env {
  teamsCantMiss: string[];
}

let cached: Config | null = null;

export function loadConfig(): Config {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid monitor configuration:\n${issues}\n\nSee monitor/.env.example.`);
  }
  const env = parsed.data;
  cached = {
    ...env,
    teamsCantMiss: env.TEAMS_CANT_MISS.split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  };
  return cached;
}
