import http from "node:http";
import { URL } from "node:url";
import { buildOAuthClient, saveToken, GMAIL_SCOPES } from "../gmail";
import { log } from "../logger";

/**
 * One-time Gmail authorization (installed-app flow). Spins up a tiny localhost
 * server to catch the OAuth redirect, exchanges the code, and saves a read-only
 * token to monitor/state/gmail-token.json.
 *
 * Prerequisite: monitor/state/gmail-credentials.json (a "Desktop app" OAuth client
 * downloaded from Google Cloud Console, with the Gmail API enabled). Add
 * http://localhost:53682/oauth2callback as an authorized redirect URI.
 */
const PORT = 53682;
const REDIRECT = `http://localhost:${PORT}/oauth2callback`;

async function main(): Promise<void> {
  const client = await buildOAuthClient(REDIRECT);
  const authUrl = client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: GMAIL_SCOPES,
  });

  const code: string = await new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (!req.url?.startsWith("/oauth2callback")) {
        res.writeHead(404).end();
        return;
      }
      const params = new URL(req.url, REDIRECT).searchParams;
      const c = params.get("code");
      const err = params.get("error");
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<h2>Done. You can close this tab and return to the terminal.</h2>");
      server.close();
      if (err || !c) reject(new Error(err ?? "no code returned"));
      else resolve(c);
    });
    server.listen(PORT, () => {
      console.log(`\nOpen this URL in your browser to authorize Gmail (read-only):\n\n${authUrl}\n`);
    });
  });

  const { tokens } = await client.getToken(code);
  await saveToken(tokens);
  log.info("Gmail authorized; token saved to monitor/state/gmail-token.json");
  process.exit(0);
}

main().catch((err) => {
  log.error({ err: String(err) }, "Gmail auth failed");
  process.exit(1);
});
