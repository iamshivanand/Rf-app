import { createConnection } from "node:net";
import { Injectable, Logger } from "@nestjs/common";
// Value import: ConfigService is constructor-injected (see scripts/check-di-imports.mjs).
import { ConfigService } from "@nestjs/config";

export interface SendMailInput {
  to: string;
  subject: string;
  text: string;
}

export function extractEmailAddress(value: string): string {
  const match = value.match(/<([^>]+)>/);
  return (match ? match[1]! : value).trim();
}

export function formatSmtpMessage(from: string, to: string, subject: string, text: string): string {
  const safeSubject = subject.replace(/[\r\n]+/g, " ").trim();
  const normalizedBody = text.replace(/\r?\n/g, "\r\n").replace(/(^|\r\n)\./g, "$1..");
  return [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${safeSubject}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "",
    normalizedBody,
    ".",
    "",
  ].join("\r\n");
}

function sendSmtp(host: string, port: number, from: string, input: SendMailInput): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host, port });
    socket.setTimeout(5_000);

    let buffer = "";
    let step: "greeting" | "ehlo" | "mail_from" | "rcpt_to" | "data_cmd" | "data_body" | "quit" =
      "greeting";

    const fail = (err: Error) => {
      socket.destroy();
      reject(err);
    };

    socket.on("timeout", () => fail(new Error("SMTP socket timed out")));
    socket.on("error", (err) => fail(err));

    const writeLine = (line: string) => {
      socket.write(`${line}\r\n`);
    };

    const onResponse = (code: number, line: string) => {
      if (code >= 400) {
        fail(new Error(`SMTP ${code} at ${step}: ${line}`));
        return;
      }
      if (step === "greeting") {
        step = "ehlo";
        writeLine("EHLO rfapp.local");
      } else if (step === "ehlo") {
        step = "mail_from";
        writeLine(`MAIL FROM:<${extractEmailAddress(from)}>`);
      } else if (step === "mail_from") {
        step = "rcpt_to";
        writeLine(`RCPT TO:<${extractEmailAddress(input.to)}>`);
      } else if (step === "rcpt_to") {
        step = "data_cmd";
        writeLine("DATA");
      } else if (step === "data_cmd") {
        step = "data_body";
        socket.write(formatSmtpMessage(from, input.to, input.subject, input.text));
      } else if (step === "data_body") {
        step = "quit";
        writeLine("QUIT");
      } else if (step === "quit") {
        socket.end();
        resolve();
      }
    };

    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      while (true) {
        const idx = buffer.indexOf("\r\n");
        if (idx === -1) break;
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        const match = line.match(/^(\d{3})([ -])(.*)$/);
        if (!match) continue;
        // Multi-line SMTP responses use '-' until the final ' ' line.
        if (match[2] === "-") continue;
        onResponse(Number.parseInt(match[1]!, 10), line);
      }
    });
  });
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly config: ConfigService) {}

  async sendMail(input: SendMailInput): Promise<boolean> {
    if (this.config.get<string>("SMTP_ENABLED") === "false") {
      return false;
    }
    const host = this.config.get<string>("SMTP_HOST") ?? "127.0.0.1";
    const port = Number(this.config.get<string>("SMTP_PORT") ?? 1025);
    const from = this.config.get<string>("SMTP_FROM") ?? "RFApp <noreply@rfapp.local>";

    try {
      await sendSmtp(host, port, from, input);
      return true;
    } catch (error) {
      this.logger.warn(
        `Could not send email "${input.subject}" to ${input.to}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }
}
