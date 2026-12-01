# @nexus-cms/adapter-smtp

`EmailSender` (from `@nexus-cms/core`) over SMTP, with nodemailer.

```ts
import { SmtpEmailSender } from "@nexus-cms/adapter-smtp";

const email = new SmtpEmailSender({
  url: "smtps://user:password@smtp.example.com:465",
  from: "NEXUS CMS <no-reply@example.com>",
});
await email.verify(); // optional connection check
await email.send({ to: "jane@example.com", subject: "Hello", text: "..." });
await email.close();
```

- `from` must not contain line breaks. Recipients must be a single valid address (at most 254 characters); otherwise `EmailAddressError` is thrown. Line breaks in the subject are replaced and the subject is cut to 200 characters. This prevents header injection.
- In NEXUS it is used when `EMAIL_DRIVER=smtp`, with `SMTP_URL` and `EMAIL_FROM`.

## Tests

```sh
docker compose --profile mail up -d mailpit
SMTP_TEST_URL=smtp://127.0.0.1:1025 MAILPIT_API_URL=http://127.0.0.1:8025 NEXUS_REQUIRE_SMTP=1 pnpm --filter @nexus-cms/adapter-smtp test
```

Sends real messages to Mailpit and reads them back through its API. Skipped without `SMTP_TEST_URL` and `MAILPIT_API_URL`.
