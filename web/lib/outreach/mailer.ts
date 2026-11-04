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
  /** Where replies should go (the managed mailbox routes them per conversation). */
  replyTo?: string | null;
};

export type InboundMail = {
  from: string;
  subject: string;
  text: string;
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  date: string;
  /** PDF or image attachments (an invoice, a media kit), small ones only. */
  attachments?: MailAttachment[];
};

export type MailAttachment = { name: string; type: string; data: string };

/** The attachments worth reading: PDFs and images up to 4 MB, at most three. */
export function usefulAttachments(list: { filename?: string; contentType: string; content: Buffer; size?: number }[] | undefined): MailAttachment[] {
  return (list ?? [])
    .filter((a) => ["application/pdf", "image/png", "image/jpeg"].includes(a.contentType) && a.content.length <= 4 * 1024 * 1024)
    .slice(0, 3)
    .map((a) => ({ name: (a.filename ?? "file").slice(0, 120), type: a.contentType, data: a.content.toString("base64") }));
}

/** A mailbox to send from and read replies in: a password (app password) or an OAuth access token. */
export type MailAccount = {
  host: string;
  port: number;
  imapHost: string;
  imapPort: number;
  user: string;
  from: string;
  auth: { pass: string } | { accessToken: string };
  /** The platform's managed mailbox (lib/outreach/managed): replies come by webhook, not IMAP. */
  managed?: { slug: string; domain: string; workspaceId: string };
};

/** The installation-wide mailbox from environment variables (system emails, and the fallback). */
export function envMailAccount(): MailAccount | null {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) return null;
  return {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 465),
    imapHost: process.env.IMAP_HOST ?? process.env.SMTP_HOST.replace(/^smtp\./, "imap."),
    imapPort: Number(process.env.IMAP_PORT ?? 993),
    user: process.env.IMAP_USER ?? process.env.SMTP_USER,
    from: process.env.SMTP_FROM ?? process.env.SMTP_USER,
    auth: { pass: process.env.IMAP_PASS ?? process.env.SMTP_PASS },
  };
}

export function mailerConfigured() {
  return envMailAccount() !== null;
}

function transportFor(account: MailAccount) {
  return nodemailer.createTransport({
    host: account.host,
    port: account.port,
    secure: account.port === 465,
    auth: "accessToken" in account.auth ? { type: "OAuth2", user: account.user, accessToken: account.auth.accessToken } : { user: account.user, pass: account.auth.pass },
  });
}

export async function sendMail(mail: OutgoingMail, account: MailAccount | null = envMailAccount()): Promise<{ messageId: string }> {
  if (!account) throw new Error("mailbox_not_configured");
  const info = await transportFor(account).sendMail({
    from: { name: mail.fromName, address: account.from },
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    inReplyTo: mail.inReplyTo ?? undefined,
    references: mail.references?.length ? mail.references : undefined,
    replyTo: mail.replyTo ?? undefined,
  });
  return { messageId: info.messageId };
}

/** Checks both sides of a mailbox before it's saved: SMTP login, then IMAP login. */
export async function verifyMailAccount(account: MailAccount) {
  await transportFor(account).verify();
  const client = imapClient(account);
  await client.connect();
  await client.logout().catch(() => {});
}

function imapClient(account: MailAccount) {
  return new ImapFlow({
    host: account.imapHost,
    port: account.imapPort,
    secure: account.imapPort === 993,
    auth: "accessToken" in account.auth ? { user: account.user, accessToken: account.auth.accessToken } : { user: account.user, pass: account.auth.pass },
    logger: false,
  });
}

/**
 * Messages in the inbox from the given senders since `since`. Nothing is changed in
 * the mailbox (no read flags), so it's safe on a shared inbox; the caller skips
 * messages it has already processed by Message-ID.
 */
export async function fetchInbound(since: Date, fromAddresses: string[], account: MailAccount | null = envMailAccount()): Promise<InboundMail[]> {
  if (!account || fromAddresses.length === 0) return [];
  const client = imapClient(account);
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
          attachments: usefulAttachments(parsed.attachments),
        });
      }
    }
  } finally {
    lock.release();
    await client.logout().catch(() => {});
  }
  return out;
}
