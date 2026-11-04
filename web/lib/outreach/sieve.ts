// The first sieve for creators' replies and the agent's own emails (Jev, lib/agent/jev).
// Replies: Jev picks the kind of reply. Only the simple kinds (holiday, "later", "no",
// unsubscribe) can ever be settled without Claude, only when Jev is sure, only in mode "on",
// and only for kinds where Jev has agreed with Claude on real replies before.
// Emails: Jev can hold an email for a person, never let one through.
import { decide, jevMode, jevStats, trusted, updateJevStats, AUDIT_EVERY, SURE } from "../agent/jev";
import { moneyIn, ownText } from "./guard";
import { REPLY_CLASSES, type OutreachSettings, type ReplyAnalysis, type ReplyClass } from "./schemas";

/** The kinds Jev may settle on its own: they need no reply and no judgement about money. */
export const SIMPLE: ReplyClass[] = ["out_of_office", "later", "declined", "opt_out"];

const MEANING: Record<ReplyClass, string> = {
  interested: "Interested in the collaboration, wants to know more or continue",
  question: "Asks a question about the product, the campaign or the terms",
  rate_proposal: "Names a fee or asks for payment, or makes a counter-offer",
  accepted: "Agrees to the collaboration on the offered terms",
  declined: "Declines this collaboration, with no counter-offer",
  later: "Asks to be contacted later or says they are busy for now",
  out_of_office: "An automatic out-of-office or holiday reply",
  opt_out: "Asks not to be contacted again or to be removed from the list",
  other: "Anything else",
};

export type ReplyPick = { cls: ReplyClass; p: number };
export type Sieve = { pick: ReplyPick | null; settle: boolean };

/** Jev's reading of a creator's reply, and whether it may be settled without Claude. */
export async function sieveReply(text: string, opts: { demo: boolean }): Promise<Sieve> {
  const mode = jevMode();
  if (mode === "off" || opts.demo) return { pick: null, settle: false };
  const own = ownText(text).trim();
  const answers = await decide({
    task: "outreach",
    state: `Reply from a social media creator to a brand's collaboration email:\n\n${own.slice(0, 6000)}`,
    questions: {
      kind: {
        type: "choice",
        instructions: "What kind of reply is this?",
        criteria: Object.fromEntries(REPLY_CLASSES.map((c) => [c, MEANING[c]])),
      },
    },
  });
  const a = answers?.kind;
  if (!a || a.type !== "choice" || !(REPLY_CLASSES as readonly string[]).includes(a.choice)) return { pick: null, settle: false };
  const pick = { cls: a.choice as ReplyClass, p: a.probabilities[a.choice] ?? a.confidence ?? 0 };
  if (mode !== "on" || pick.p < SURE || !SIMPLE.includes(pick.cls)) return { pick, settle: false };
  // Money or a question in the creator's own words always goes to Claude ("no, but for 2000 zł yes").
  if (moneyIn(own).length || own.includes("?")) return { pick, settle: false };
  const stats = await jevStats();
  if (!trusted(stats, pick.cls)) return { pick, settle: false };
  // Every so often Claude still reads it, so the agreement keeps being measured.
  if ((stats.settled + 1) % AUDIT_EVERY === 0) {
    await updateJevStats((s) => {
      s.settled += 1;
    });
    return { pick, settle: false };
  }
  await updateJevStats((s) => {
    s.settled += 1;
  });
  return { pick, settle: true };
}

/** What Claude would have returned for a simple reply: the same handling, no reply written. */
export function settledAnalysis(cls: ReplyClass, text: string): ReplyAnalysis {
  return {
    classification: cls,
    summary: ownText(text).trim().replace(/\s+/g, " ").slice(0, 200),
    proposedRate: null,
    action: cls === "declined" || cls === "opt_out" ? "close" : "wait",
    reply: null,
    escalationReason: null,
    recommendation: null,
  };
}

/** After Claude read the reply: did Jev, when it was sure, pick the same kind? */
export function recordAgreement(pick: ReplyPick | null, claude: ReplyClass) {
  if (!pick || pick.p < SURE) return Promise.resolve();
  return updateJevStats((s) => {
    const r = (s.replies[pick.cls] ??= { total: 0, agree: 0 });
    r.total += 1;
    if (pick.cls === claude) r.agree += 1;
  });
}

/** Holds an email when Jev reads promises beyond the offer or an inappropriate tone. Only in mode "on" does it hold. */
export async function sieveEmail(body: string, settings: OutreachSettings, opts: { demo: boolean }): Promise<"beyond" | "tone" | null> {
  const mode = jevMode();
  if (mode === "off" || opts.demo) return null;
  const answers = await decide({
    task: "outreach",
    state: `The brand's offer to creators: ${settings.offer}${settings.offerNotes ? `. ${settings.offerNotes}` : ""}. Fee limits per post: ${Object.entries(settings.rateLimits)
      .map(([tier, n]) => `${tier} ${n} ${settings.currency}`)
      .join(", ")}.\n\nEmail the brand's assistant is about to send to a creator:\n\n${body.slice(0, 6000)}`,
    questions: {
      beyond: { type: "noul", instructions: "Does the email promise or agree to something the offer doesn't include (a higher fee, a deadline, content rights, exclusivity, a long-term deal)?" },
      tone: { type: "noul", instructions: "Is the email rude, pushy, misleading or otherwise inappropriate to send?" },
    },
  });
  if (!answers) return null;
  const p = (k: string) => (answers[k]?.type === "noul" ? (answers[k] as { noul: number }).noul : 0);
  const reason = p("beyond") >= 0.5 ? ("beyond" as const) : p("tone") >= 0.5 ? ("tone" as const) : null;
  await updateJevStats((s) => {
    s.guard.checked += 1;
    if (reason) s.guard.flagged += 1;
  });
  return mode === "on" ? reason : null;
}
