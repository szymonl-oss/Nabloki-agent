// Real mailbox over SMTP (send) and IMAP (read replies). Works with Gmail/Google
// Workspace using an app password, and with any regular mail provider.
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import nodemailer from "nodemailer";

export type OutgoingMail = {
  to: string;
  fromName: string;
  subject: string;
  text: string;
  inReplyTo?: string | null;
  references?: string[];
};

export type InboundMail = {
  from: string;
  subject: string;
  text: string;
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  date: string;
};

export function mailerConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

const smtpPort = () => Number(process.env.SMTP_PORT ?? 465);

export async function sendMail(mail: OutgoingMail): Promise<{ messageId: string }> {
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: smtpPort(),
    secure: smtpPort() === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  const from = process.env.SMTP_FROM ?? process.env.SMTP_USER!;
  const info = await transport.sendMail({
    from: { name: mail.fromName, address: from },
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    inReplyTo: mail.inReplyTo ?? undefined,
    references: mail.references?.length ? mail.references : undefined,
  });
  return { messageId: info.messageId };
}

/**
 * Messages in the inbox from the given senders since `since`. Nothing is changed in
 * the mailbox (no read flags), so it's safe on a shared inbox; the caller skips
 * messages it has already processed by Message-ID.
 */
export async function fetchInbound(since: Date, fromAddresses: string[]): Promise<InboundMail[]> {
  if (!mailerConfigured() || fromAddresses.length === 0) return [];
  const client = new ImapFlow({
    host: process.env.IMAP_HOST ?? process.env.SMTP_HOST!.replace(/^smtp\./, "imap."),
    port: Number(process.env.IMAP_PORT ?? 993),
    secure: true,
    auth: { user: process.env.IMAP_USER ?? process.env.SMTP_USER!, pass: process.env.IMAP_PASS ?? process.env.SMTP_PASS! },
    logger: false,
  });
  const out: InboundMail[] = [];
  await client.connect();
  const lock = await client.getMailboxLock("INBOX");
  try {
    const senders = fromAddresses.slice(0, 200).map((from) => ({ from }));
    const uids = await client.search(
      senders.length === 1 ? { since, ...senders[0] } : { since, or: senders },
      { uid: true },
    );
    if (uids && uids.length) {
      for await (const msg of client.fetch(uids, { source: true }, { uid: true })) {
        if (!msg.source) continue;
        const parsed = await simpleParser(msg.source);
        const refs = parsed.references;
        out.push({
          from: parsed.from?.value[0]?.address?.toLowerCase() ?? "",
          subject: parsed.subject ?? "",
          text: (parsed.text ?? "").slice(0, 8000),
          messageId: parsed.messageId ?? null,
          inReplyTo: parsed.inReplyTo ?? null,
          references: Array.isArray(refs) ? refs : refs ? [refs] : [],
          date: (parsed.date ?? new Date()).toISOString(),
        });
      }
    }
  } finally {
    lock.release();
    await client.logout().catch(() => {});
  }
  return out;
}
