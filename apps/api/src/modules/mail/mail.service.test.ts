import { describe, expect, it } from "vitest";
import { extractEmailAddress, formatSmtpMessage, MailService } from "./mail.service.js";

describe("MailService", () => {
  it("extracts bare email address and formats RFC-5322 message with dot stuffing", () => {
    expect(extractEmailAddress("RFApp <noreply@rfapp.local>")).toBe("noreply@rfapp.local");
    const msg = formatSmtpMessage(
      "RFApp <noreply@rfapp.local>",
      "user@demo.local",
      "Hello\r\nWorld",
      "Line 1\n.Dot line",
    );
    expect(msg).toContain("Subject: Hello World\r\n");
    expect(msg).toContain("Line 1\r\n..Dot line\r\n.\r\n");
  });

  it("never throws when SMTP server is unreachable or disabled", async () => {
    const disabled = new MailService({
      get: (key: string) => (key === "SMTP_ENABLED" ? "false" : undefined),
    } as never);
    await expect(
      disabled.sendMail({ to: "a@demo.local", subject: "Test", text: "Body" }),
    ).resolves.toBe(false);

    const unreachable = new MailService({
      get: (key: string) => (key === "SMTP_PORT" ? "65432" : undefined),
    } as never);
    await expect(
      unreachable.sendMail({ to: "a@demo.local", subject: "Test", text: "Body" }),
    ).resolves.toBe(false);
  });
});
