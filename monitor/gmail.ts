import { google } from "googleapis";
import type { OAuth2Client } from "google-auth-library";
import type { Config } from "./config";
import { readJson, writeJson } from "./store";
import { log } from "./logger";

// Read-only: the tool can read your OTP mail but cannot send, delete, or modify anything.
export const GMAIL_SCOPES = ["https://www.googleapis.com/auth/gmail.readonly"];

const CREDENTIALS_FILE = "gmail-credentials.json";
const TOKEN_FILE = "gmail-token.json";

interface InstalledCredentials {
  installed?: { client_id: string; client_secret: string; redirect_uris?: string[] };
  web?: { client_id: string; client_secret: string; redirect_uris?: string[] };
}

export async function buildOAuthClient(redirectUri?: string): Promise<OAuth2Client> {
  const creds = await readJson<InstalledCredentials>(CREDENTIALS_FILE);
  if (!creds) {
    throw new Error(
      `Missing monitor/state/${CREDENTIALS_FILE}. Download an OAuth "Desktop app" client ` +
        `from Google Cloud Console (Gmail API enabled) and save it there.`
    );
  }
  const conf = creds.installed ?? creds.web;
  if (!conf) throw new Error(`${CREDENTIALS_FILE} is not a valid OAuth client file.`);
  return new google.auth.OAuth2(
    conf.client_id,
    conf.client_secret,
    redirectUri ?? conf.redirect_uris?.[0]
  );
}

/** Build a client already loaded with the saved token, or throw a helpful error. */
export async function getAuthedClient(): Promise<OAuth2Client> {
  const client = await buildOAuthClient();
  const token = await readJson<Record<string, unknown>>(TOKEN_FILE);
  if (!token) {
    throw new Error("Gmail not authorized yet. Run `npm run monitor:auth` first.");
  }
  client.setCredentials(token);
  return client;
}

export async function saveToken(token: unknown): Promise<void> {
  await writeJson(TOKEN_FILE, token);
}

function decodeBody(data?: string): string {
  if (!data) return "";
  return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

interface GmailPart {
  mimeType?: string | null;
  body?: { data?: string | null } | null;
  parts?: GmailPart[];
}

function collectText(part: GmailPart | undefined): string {
  if (!part) return "";
  let text = "";
  if (part.mimeType === "text/plain" || part.mimeType === "text/html") {
    text += decodeBody(part.body?.data ?? undefined);
  }
  for (const p of part.parts ?? []) text += "\n" + collectText(p);
  return text;
}

/**
 * Return the newest 6-digit OTP code found in a recent FIFA email, or null.
 * Searches subject + body and ignores anything older than the configured window.
 */
export async function getLatestOtp(config: Config): Promise<string | null> {
  const auth = await getAuthedClient();
  const gmail = google.gmail({ version: "v1", auth });

  const olderThanSec = Math.max(60, config.GMAIL_OTP_MAX_AGE_SEC);
  const q = `from:(${config.GMAIL_OTP_FROM}) newer_than:1h`;
  const list = await gmail.users.messages.list({ userId: "me", q, maxResults: 5 });
  const messages = list.data.messages ?? [];
  if (messages.length === 0) return null;

  for (const ref of messages) {
    if (!ref.id) continue;
    const msg = await gmail.users.messages.get({ userId: "me", id: ref.id, format: "full" });
    const internalSec = Number(msg.data.internalDate ?? 0) / 1000;
    if (internalSec && Date.now() / 1000 - internalSec > olderThanSec) continue;

    const subject =
      msg.data.payload?.headers?.find((h) => h.name?.toLowerCase() === "subject")?.value ?? "";
    const body = collectText(msg.data.payload as GmailPart | undefined);
    const haystack = `${subject}\n${msg.data.snippet ?? ""}\n${body}`;

    // Prefer a code near an OTP-ish keyword, else fall back to any standalone 6 digits.
    const near = haystack.match(/(?:code|otp|verification|verify|pin)[^\d]{0,20}(\d{6})/i);
    const code = near?.[1] ?? haystack.match(/\b(\d{6})\b/)?.[1];
    if (code) {
      log.info({ msgId: ref.id }, "gmail: found OTP code");
      return code;
    }
  }
  return null;
}
