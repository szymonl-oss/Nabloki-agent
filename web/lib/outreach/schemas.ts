import { z } from "zod";
import type { Payee } from "../payees";
import { CREATOR_TIERS } from "../agent/schemas";
import { productionSettingsSchema, type Production } from "../production/schemas";

export type Tier = (typeof CREATOR_TIERS)[number];

/** How much the agent may do on its own for a type of message. */
export const AUTONOMY = ["approve", "veto", "auto"] as const;
export type Autonomy = (typeof AUTONOMY)[number];

export const outreachSettingsSchema = z.object({
  brandName: z.string().trim().min(1).max(120),
  senderName: z.string().trim().min(1).max(120),
  signature: z.string().trim().max(500),
  /** Sender's postal address: required in first emails by US CAN-SPAM and Canada's CASL. */
  senderAddress: z.string().trim().max(300).optional(),
  offer: z.enum(["gifting", "paid", "affiliate", "mixed"]),
  /**
   * What the creator gets besides any fee: a parcel, a visit (restaurant, salon, hotel…),
   * digital access (an app, an account), an event invitation, or only the fee. Missing on old
   * campaigns: a parcel, as before.
   */
  reward: z.enum(["product", "visit", "digital", "event", "cash"]).optional(),
  /** What counts as success: sales (discount code), sign-ups/bookings/installs (a tracked link per creator), or reach. */
  goal: z.enum(["sales", "signups", "reach"]).optional(),
  /** Visit times offered to creators (ISO local date-time, "2026-11-20T18:00"); the creator picks one. */
  slots: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)).max(20).optional(),
  /** Access codes or invite links handed out one per creator (digital access). */
  accessCodes: z.array(z.string().trim().min(1).max(300)).max(500).optional(),
  /**
   * The industry rules (lib/rules) the person reviewed and confirmed before the start: the
   * categories they apply to this campaign. Required when any apply.
   */
  rules: z
    .object({
      categories: z.array(z.enum(["alcohol", "gambling", "supplements", "otc_drugs", "prescription_drugs", "finance", "crypto", "nicotine", "cbd", "children", "political"])).max(11),
      confirmedAt: z.string().max(40),
    })
    .optional(),
  /**
   * The kind of collaboration (lib/collabTypes): a post (default), content for the brand's ads
   * (UGC), a monthly ambassador, a commission on sales, an event, or a giveaway.
   */
  collab: z.enum(["post", "ugc", "ambassador", "affiliate", "event", "giveaway"]).optional(),
  /** UGC: how long the brand may use the content in its ads. */
  ugcMonths: z.number().int().min(1).max(60).optional(),
  /** Ambassador: how many months. */
  months: z.number().int().min(1).max(24).optional(),
  /** Affiliate: the creator's share of sales from their code and link. */
  commissionPercent: z.number().min(1).max(80).optional(),
  giveawayPrize: z.string().trim().max(300).optional(),
  /** Ads from the creator's account (partnership ads, Spark Ads) for this many days; 0 or missing: none. */
  whitelistDays: z.number().int().min(0).max(365).optional(),
  /**
   * Who else must approve (copied from the company's settings): agreements by a lawyer or the
   * legal team, fees above an amount by a manager. The designated person's click sends it;
   * anyone else's click is recorded as a first approval.
   */
  approvals: z
    .object({
      contract: z.email().max(254).nullable().optional(),
      spend: z.object({ above: z.number().min(0), currency: z.string().length(3), by: z.email().max(254) }).nullable().optional(),
    })
    .optional(),
  /** Where the tracked links lead (sign-up, booking, app store page); defaults to the brand's site. */
  landingUrl: z.string().trim().max(500).optional(),
  offerNotes: z.string().trim().max(1500).describe("What we offer and on what terms"),
  currency: z.string().trim().length(3),
  /** Highest fee per post the agent may agree to, per creator tier. */
  rateLimits: z.object({
    nano: z.number().min(0),
    micro: z.number().min(0),
    mid: z.number().min(0),
    macro: z.number().min(0),
  }),
  dailyLimit: z.number().int().min(1).max(200),
  vetoHours: z.number().min(0).max(72),
  followUpDays: z.tuple([z.number().min(1).max(30), z.number().min(1).max(60)]),
  autonomy: z.object({
    first: z.enum(AUTONOMY),
    followUp: z.enum(AUTONOMY),
    reply: z.enum(AUTONOMY),
  }),
  /** Stage 3 (producer). Filled with defaults when the first deal is agreed. */
  production: productionSettingsSchema.optional(),
  /** Answers a person gave once to a question the agent couldn't answer: used for the same question later. */
  faq: z.array(z.object({ q: z.string().trim().max(300), a: z.string().trim().max(1500) })).max(30).optional(),
  /** Minimum fit score (0-100): the agent doesn't propose creators below it (set by a settings proposal or by hand). */
  minFit: z.number().int().min(0).max(100).optional(),
  /** Campaign facts the agent answers creators from: what they get, when, how, where. */
  facts: z
    .object({ gets: z.string().trim().max(500).optional(), when: z.string().trim().max(300).optional(), how: z.string().trim().max(500).optional(), where: z.string().trim().max(300).optional() })
    .optional(),
  /** House style learned from a person's edits ("shorter", "no emojis"…), editable; used when the agent writes. */
  styleNotes: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
});
export type OutreachSettings = z.infer<typeof outreachSettingsSchema>;

export type MessageKind =
  | "first"
  | "followup"
  | "reply"
  | "dm"
  | "inbound"
  // sent by the creator through their portal (no email thread behind it)
  | "portal"
  // producer (stage 3)
  | "details_request"
  | "contract"
  | "brief"
  | "reminder"
  | "feedback"
  | "tracking"
  // results (stage 4)
  | "stats_request"
  | "invoice_request"
  | "next_offer";
export type MessageStatus =
  | "awaiting_approval" // waits for a click
  | "scheduled" // goes out at sendAt unless vetoed
  | "sent"
  | "cancelled"
  | "failed"
  | "manual" // DM draft the person sends by hand
  | "received";

export type Message = {
  id: string;
  direction: "out" | "in";
  kind: MessageKind;
  subject: string;
  body: string;
  createdAt: string;
  sendAt: string | null;
  sentAt: string | null;
  status: MessageStatus;
  /** SMTP Message-ID, used to thread replies. */
  messageId: string | null;
  error: string | null;
  /** Who approved, wrote or edited it (a person's email). Such a message is never held back by the agent's checks. */
  approvedBy?: string | null;
  /** Why the pre-send check held it for a person (one line per reason). */
  heldFor?: string[];
  /** A person changed the agent's text before it went out. */
  edited?: boolean;
  /** For the person: the text in their language when the creator writes in another (lib/translate). */
  translation?: { to: string; of: string; text: string } | null;
};

export const REPLY_CLASSES = [
  "interested",
  "question",
  "rate_proposal",
  "accepted",
  "declined",
  "later",
  "out_of_office",
  "opt_out",
  "other",
] as const;
export type ReplyClass = (typeof REPLY_CLASSES)[number];

export type DealStatus =
  | "finding_contact"
  | "manual" // no public email: DM draft for the person to send
  | "ready" // first message drafted, waiting for approval or veto window
  | "contacted"
  | "replied" // agent is answering
  | "needs_you"
  | "agreed"
  | "declined"
  | "opted_out"
  | "no_response"
  | "stopped";

export type EscalationReason = "rate_above_limit" | "currency_mismatch" | "unusual_terms" | "agreement" | "model_unsure" | "send_failed";

export type Deal = {
  id: string;
  creatorId: string;
  campaignId: string;
  creatorName: string;
  tier: Tier;
  language: string;
  email: string | null;
  emailSource: string | null;
  status: DealStatus;
  messages: Message[];
  followUpsSent: number;
  lastOutboundAt: string | null;
  lastClassification: ReplyClass | null;
  proposedRate: { amount: number; currency: string } | null;
  agreedRate: { amount: number; currency: string } | null;
  escalation: { reason: EscalationReason; summary: string; recommendation: string; suggestedReply: string | null } | null;
  /** Stage 3: everything after the deal is agreed. */
  production?: Production;
  /** The team member looking after this collaboration. */
  assignee?: string | null;
  /** Internal notes: never sent to the creator or shown to the client. */
  notes?: DealNote[];
  /** Waiting for a free slot in the person's day (lib/capacity): no email yet. */
  waitingForSlot?: boolean;
  /** People who already approved the agreed terms, while a designated approver (a manager) still has to. */
  termsApprovals?: { by: string; at: string }[];
  /** Who is paid (a private person or a company) and the tax papers handed in (lib/payees). */
  payee?: Payee | null;
  /** The creator's manager or agency, when they answer for the creator (replies go to them). */
  manager?: { name: string | null; email: string; rateCard: { format: string; amount: number; currency: string }[]; byWords?: boolean } | null;
  /** This creator's own tracked link (lib/tracking): clicks and conversions counted per creator. */
  tracking?: { code: string; clicks: number; conversions: number; value: number; byType: Record<string, number> } | null;
};

export type DealNote = { id: string; by: string; at: string; text: string };

export type OutreachEvent = {
  at: string;
  kind:
    | "started"
    | "contact_found"
    | "contact_missing"
    | "drafted"
    | "sent"
    | "send_failed"
    | "reply"
    | "escalated"
    | "agreed"
    | "declined"
    | "opted_out"
    | "follow_up"
    | "no_response"
    | "paused"
    | "resumed"
    | "vetoed"
    | "person_action"
    | "client_review_requested"
    | "client_approved"
    | "client_changes"
    | "approved"
    | "resolved"
    | "daily_limit"
    | "held"
    | "production_started"
    | "contract_ready"
    | "contract_sent"
    | "contract_accepted"
    | "order_created"
    | "ship_manually"
    | "shipped"
    | "shipping_quoted"
    | "ship_failed"
    | "delivered"
    | "visit_booked"
    | "cycle_started"
    | "manager_replied"
    | "approval_recorded"
    | "access_sent"
    | "brief_sent"
    | "draft_received"
    | "content_approved"
    | "changes_requested"
    | "reminder"
    | "overdue"
    | "published"
    | "results_collected"
    | "stats_requested"
    | "invoice_requested"
    | "invoice_received"
    | "paid"
    | "rated"
    | "next_offer_drafted";
  dealId?: string;
  detail?: string;
  /** Who did it, for actions taken by a person (approvals, assignments…). */
  by?: string;
  /** Approved together with similar items in one pack (after reviewing the list). */
  batch?: string;
};

export type Outreach = {
  settings: OutreachSettings;
  paused: boolean;
  createdAt: string;
  deals: Deal[];
  sentLog: string[]; // ISO timestamps of sent emails, for the daily limit
  events: OutreachEvent[];
  lastTickAt: string | null;
  /** Latest written summary of results (stage 4). */
  report?: { text: string; at: string } | null;
  /** Attention items the person was already notified about. */
  notifiedKeys?: string[];
  /** Decisions that already got their one reminder after waiting over a day. */
  remindedKeys?: string[];
  /** Who the agent proposed in place of a creator who declined, opted out or never replied. */
  replacements?: Replacement[];
  /** Campaigns whose plan ran out of creators: the person asked for more or said not now. */
  moreRequests?: { campaignId: string; status: "requested" | "dismissed"; at: string; by?: string }[];
  /** Settings proposals the person turned down: they don't come back. */
  dismissedProposals?: string[];
  /** How many rated collaborations the person saw in the "what next" summary. */
  nextStepsSeen?: number;
  /** The follow-up campaign started from this one's best creators ("Repeat with the best"). */
  repeatedRunId?: string | null;
  /** A person's edits of the agent's texts, before and after: the agent learns house style from them. */
  edits?: { at: string; kind: MessageKind; before: string; after: string; learned: boolean }[];
};

export type Replacement = {
  /** The conversation that ended. */
  forDealId: string;
  /** null: nobody suitable is left in the plan. */
  creatorId: string | null;
  status: "proposed" | "accepted" | "rejected" | "none";
  at: string;
};

// ---- What the model returns ----

export const contactSchema = z.object({
  email: z.string().nullable().describe("Public business email, exactly as published, or null"),
  sourceUrl: z.string().nullable().describe("Page where the email is published"),
  note: z.string().describe("Where you looked, one sentence"),
});

export const draftSchema = z.object({
  subject: z.string(),
  body: z.string().describe("Email body without signature or footer"),
});
export type Draft = z.infer<typeof draftSchema>;

export const replyAnalysisSchema = z.object({
  classification: z.enum(REPLY_CLASSES),
  summary: z.string().describe("One sentence: what the creator said"),
  proposedRate: z
    .object({ amount: z.number(), currency: z.string() })
    .nullable()
    .describe("Fee per post the creator asked for, if any"),
  action: z.enum(["reply", "escalate", "close", "wait"]),
  reply: z.string().nullable().describe("Email body to send back, without signature or footer"),
  escalationReason: z.string().nullable(),
  recommendation: z.string().nullable().describe("If escalating: what you recommend the brand does"),
});
export type ReplyAnalysis = z.infer<typeof replyAnalysisSchema>;
