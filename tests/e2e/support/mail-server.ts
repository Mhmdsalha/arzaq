import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import { dirname } from "node:path";

/**
 * A tiny SMTP server for end-to-end tests. It accepts every message and appends it to a file,
 * so a test can read the verification code the app sent. It never relays anything.
 */
export const MAIL_PORT = 2526;
export const MAIL_LOG = "test-results/e2e-mail.jsonl";

export function startMailServer(): Promise<Server> {
  mkdirSync(dirname(MAIL_LOG), { recursive: true });
  writeFileSync(MAIL_LOG, "");

  const server = createServer((socket) => {
    let buffer = "";
    let inData = false;
    let recipients: string[] = [];
    let loginStep = 0;
    const reply = (line: string) => socket.write(`${line}\r\n`);

    reply("220 e2e-mail ready");

    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");

      while (true) {
        if (inData) {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end === -1) return;

          const raw = buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          inData = false;
          appendFileSync(MAIL_LOG, `${JSON.stringify({ to: recipients, raw })}\n`);
          recipients = [];
          reply("250 OK");
          continue;
        }

        const lineEnd = buffer.indexOf("\r\n");
        if (lineEnd === -1) return;

        const line = buffer.slice(0, lineEnd);
        buffer = buffer.slice(lineEnd + 2);
        const command = line.slice(0, 4).toUpperCase();

        // AUTH LOGIN sends the user name, then the password, each on its own line.
        if (loginStep === 1) {
          loginStep = 2;
          reply("334 UGFzc3dvcmQ6");
          continue;
        }

        if (loginStep === 2) {
          loginStep = 0;
          reply("235 OK");
          continue;
        }

        if (command === "EHLO") {
          reply("250-e2e-mail");
          reply("250 AUTH PLAIN LOGIN");
        } else if (command === "HELO") {
          reply("250 e2e-mail");
        } else if (command === "AUTH") {
          if (/^AUTH LOGIN$/i.test(line)) {
            loginStep = 1;
            reply("334 VXNlcm5hbWU6");
          } else {
            reply("235 OK");
          }
        } else if (command === "RCPT") {
          recipients.push(line.replace(/^RCPT TO:\s*<?([^>]*)>?.*$/i, "$1").toLowerCase());
          reply("250 OK");
        } else if (command === "DATA") {
          inData = true;
          reply("354 End with .");
        } else if (command === "QUIT") {
          reply("221 Bye");
          socket.end();
          return;
        } else {
          reply("250 OK");
        }
      }
    });
  });

  return new Promise((resolve) => server.listen(MAIL_PORT, "127.0.0.1", () => resolve(server)));
}

/** Waits for the newest message sent to `to` and returns the first six-digit code in its text. */
export async function waitForCode(to: string, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const messages = readFileSync(MAIL_LOG, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { to: string[]; raw: string })
      .filter((message) => message.to.includes(to.toLowerCase()));
    const latest = messages.at(-1);
    const code = latest ? decodeBodies(latest.raw).match(/\b\d{6}\b/)?.[0] : undefined;

    if (code) return code;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  throw new Error(`No code was emailed to ${to}`);
}

/** Decodes the base64 and quoted-printable parts of a MIME message into plain text. */
function decodeBodies(raw: string) {
  const parts = raw.split(/\r?\n--[^\r\n]+/);

  return parts
    .map((part) => {
      const split = part.search(/\r?\n\r?\n/);
      if (split === -1) return "";

      const headers = part.slice(0, split);
      const body = part.slice(split).trim();

      if (/content-transfer-encoding:\s*base64/i.test(headers)) {
        return Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8");
      }

      if (/content-transfer-encoding:\s*quoted-printable/i.test(headers)) {
        return body.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, hex: string) =>
          String.fromCharCode(Number.parseInt(hex, 16)),
        );
      }

      return /^content-type:\s*text\//im.test(headers) ? body : "";
    })
    .join("\n");
}
