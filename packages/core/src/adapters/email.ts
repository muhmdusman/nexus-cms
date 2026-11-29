import type { EmailMessage, EmailSender } from "../ports/email.ts";

/** Prints emails to the log. Default in local development, so verification and reset links are visible. */
export class ConsoleEmailSender implements EmailSender {
  readonly #write: (line: string) => void;

  constructor(options: { write?: (line: string) => void } = {}) {
    this.#write = options.write ?? ((line) => console.log(line));
  }

  async send(message: EmailMessage): Promise<void> {
    this.#write(
      [`--- email (console adapter, not delivered) ---`, `To: ${message.to}`, `Subject: ${message.subject}`, "", message.text, `---`].join("\n"),
    );
  }
}

/** Records emails for assertions in tests. */
export class MemoryEmailSender implements EmailSender {
  readonly sent: EmailMessage[] = [];

  async send(message: EmailMessage): Promise<void> {
    this.sent.push({ ...message });
  }
}
