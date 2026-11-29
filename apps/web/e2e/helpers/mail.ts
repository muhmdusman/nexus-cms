/** Reads the emails the app sent through SMTP, from Mailpit's HTTP API. Specs using this skip when MAILPIT_API_URL is unset. */
const api = process.env.MAILPIT_API_URL;

export const mailAvailable = Boolean(api);

interface Summary {
  ID: string;
  Subject: string;
  To: Array<{ Address: string }>;
}

export async function waitForMail(to: string, subjectPart: string): Promise<{ subject: string; text: string; link: string }> {
  for (let i = 0; i < 60; i++) {
    const list = (await (await fetch(`${api}/api/v1/messages?limit=200`)).json()) as { messages: Summary[] };
    const found = list.messages.find((m) => m.To.some((t) => t.Address.toLowerCase() === to.toLowerCase()) && m.Subject.includes(subjectPart));
    if (found) {
      const full = (await (await fetch(`${api}/api/v1/message/${found.ID}`)).json()) as { Text: string };
      const link = /https?:\/\/\S+/.exec(full.Text)?.[0];
      if (!link) throw new Error(`no link in message to ${to}: ${full.Text}`);
      return { subject: found.Subject, text: full.Text, link };
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`no email "${subjectPart}" arrived for ${to}`);
}
