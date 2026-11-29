import { createTransport, type Transporter } from "nodemailer";
import type { EmailMessage, EmailSender } from "@nexus-cms/core";

export interface SmtpOptions {
  /** e.g. smtp://127.0.0.1:1025 (no TLS, local catcher) or smtps://user:pass@smtp.example.com:465 */
  url: string;
  /** Sender shown to recipients, e.g. "NEXUS CMS <no-reply@example.com>". */
  from: string;
}

const ADDRESS_RE = /^[^\s@<>,;"()\\]+@[^\s@<>,;"()\\]+\.[^\s@<>,;"()\\]+$/;

export class EmailAddressError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmailAddressError";
  }
}

/** EmailSender over SMTP. Recipient and subject are validated so user-controlled values cannot inject headers or extra recipients. */
export class SmtpEmailSender implements EmailSender {
  readonly #transport: Transporter;
  readonly #from: string;

  constructor(options: SmtpOptions) {
    if (/[\r\n]/.test(options.from)) throw new Error("EMAIL_FROM must not contain line breaks");
    this.#from = options.from;
    this.#transport = createTransport(options.url);
  }

  async send(message: EmailMessage): Promise<void> {
    if (!ADDRESS_RE.test(message.to) || message.to.length > 254) throw new EmailAddressError("recipient must be a single plain email address");
    const subject = message.subject.replace(/[\r\n]+/g, " ").slice(0, 200);
    await this.#transport.sendMail({ from: this.#from, to: message.to, subject, text: message.text, ...(message.html ? { html: message.html } : {}) });
  }

  /** Checks the SMTP connection and credentials. Used by health checks and the CI test. */
  async verify(): Promise<void> {
    await this.#transport.verify();
  }

  close(): void {
    this.#transport.close();
  }
}
