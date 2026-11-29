export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/** Email port. Implementations: console (dev), memory (tests), SMTP/SES/Resend (optional adapters). */
export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}
