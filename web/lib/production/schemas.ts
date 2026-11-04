import { z } from "zod";
import type { Results } from "../results/schemas";

export const productionSettingsSchema = z.object({
  /** Contract template; {{placeholders}} are filled in by the agent. */
  contractTemplate: z.string().max(10000),
  discountPercent: z.number().min(0).max(90),
  /** What to ship: free text for the brief, Shopify variant IDs for automatic orders. */
  productsText: z.string().max(1000),
  shopifyVariantIds: z.array(z.string().max(80)).max(20),
  draftDays: z.number().min(1).max(60),
  publishDays: z.number().min(1).max(90),
  disclosureTags: z.array(z.string().max(60)).max(10),
  mustMention: z.array(z.string().max(120)).max(10),
});
export type ProductionSettings = z.infer<typeof productionSettingsSchema>;

export type ProductionStage =
  | "details" // asking for shipping address and posting date
  | "contract" // contract drafted → approved by the brand → accepted by the creator
  | "content" // brief sent, waiting for the creator's draft
  | "approved" // draft approved, waiting for publication
  | "published";

export type ContentReview = {
  id: string;
  at: string;
  submission: string;
  verdict: "approve" | "changes" | "escalate";
  issues: string[];
  feedback: string;
  /** A video draft the agent watched (frames, and the words when transcription is set up). */
  video?: { url: string; watched: boolean; heard: boolean; reason?: string; summary?: string; findings: { at: number; issue: string }[] } | null;
};

export type Production = {
  stage: ProductionStage;
  address: string | null;
  postingDate: string | null;
  /** `approvals`: who already approved the draft while a designated approver (legal) still has to. */
  contract: { text: string; status: "draft" | "approved" | "sent" | "accepted"; approvals?: { by: string; at: string }[] } | null;
  shipping: Shipping;
  discount: { code: string; percent: number; source: "shopify" | "local" } | null;
  brief: { text: string; sentAt: string | null } | null;
  draftDueAt: string | null;
  publishDueAt: string | null;
  remindersSent: number;
  reviews: ContentReview[];
  publishedUrl: string | null;
  /** Something only a person can do right now (approve the contract, ship by hand, judge content). */
  task: { kind: "approve_contract" | "ship_manually" | "ship_label" | "review_content" | "check_message" | "overdue" | "pay_invoice" | "comment_alert" | "disclosure_missing"; note: string } | null;
  /** Last daily look at the creator's newest posts for an unreported publication (API Direct). */
  publicationCheckedAt?: string | null;
  /** Stage 4: results, invoice and rating after publication. */
  results?: Results;
  /** UGC: the approved content was delivered to the brand (nothing is published by the creator). */
  delivered?: boolean;
  /** Ambassador: which month this is (1-based), and the earlier months' results. */
  cycle?: number;
  pastResults?: { cycle: number; results: import("../results/schemas").Results; publishedUrl: string | null }[];
  /** A visit: the time the creator picked from the offered ones. */
  booking?: { slot: string; at: string } | null;
  /** Digital access handed to this creator (one code or invite link from the pool). */
  access?: { code: string } | null;
  /** The agency's client approves the draft on the share page before the creator hears back. */
  clientReview?: ClientReview | null;
};

/**
 * "quoted": the agent prepared a parcel with a carrier (EasyPost) and waits for a click;
 * "approved": a person clicked "Ship", the label is bought once the undo window passes.
 */
export type Shipping = {
  /** "not_needed": nothing to ship (a visit, digital access, an event or only a fee). */
  status: "waiting_address" | "ordered" | "manual" | "quoted" | "approved" | "shipped" | "not_needed";
  orderRef: string | null;
  quote?: { shipmentId: string; rateId: string; amount: number; currency: string; carrier: string; service: string; to: import("../shipping").ShipAddress; at: string } | null;
  approvedAt?: string | null;
  approvedBy?: string | null;
  tracking?: { code: string; url: string | null; labelUrl: string | null } | null;
  deliveredAt?: string | null;
  checkedAt?: string | null;
};

export type ClientReview = {
  status: "pending" | "approved" | "changes";
  submission: string;
  /** What the agency (or agent) will tell the creator once the client approves. */
  feedbackToCreator: string;
  at: string;
  comment: string | null;
  decidedAt: string | null;
};

// ---- What the model returns ----

export const productionReplySchema = z.object({
  kind: z.enum(["details", "contract_accepted", "draft_submission", "published", "stats", "invoice", "question", "other"]),
  address: z.string().nullable().describe("Full shipping address if given"),
  postingDate: z.string().nullable().describe("Preferred posting date, ISO yyyy-mm-dd, if given"),
  visitSlot: z.string().nullable().describe("For a visit: the offered time the creator chose, as yyyy-mm-ddThh:mm exactly as offered; null if none"),
  submission: z.string().nullable().describe("The draft content or a link to it, verbatim"),
  publishedUrl: z.string().nullable(),
  stats: z
    .object({ views: z.string().nullable(), likes: z.string().nullable(), comments: z.string().nullable() })
    .nullable()
    .describe("Numbers the creator reported, verbatim (e.g. \"48,2 tys.\")"),
  reply: z.string().nullable().describe("Answer to a question, without signature"),
});
export type ProductionReply = z.infer<typeof productionReplySchema>;

export const contentReviewSchema = z.object({
  verdict: z.enum(["approve", "changes", "escalate"]),
  issues: z.array(z.string()),
  feedback: z.string().describe("Friendly message to the creator: thanks and, if needed, concrete changes"),
});
export type ContentReviewResult = z.infer<typeof contentReviewSchema>;

/** What the agent saw and heard in a video draft, with the moments a person should look at. */
export const videoReviewSchema = z.object({
  verdict: z.enum(["approve", "changes", "escalate"]),
  findings: z.array(z.object({ at: z.number().describe("Seconds from the start"), issue: z.string() })).describe("Each problem with the moment it is seen or said"),
  disclosureSeen: z.boolean().describe("An ad label (e.g. #reklama, #ad, 'paid partnership') is visible or said"),
  codeSeen: z.boolean().nullable().describe("The discount code is visible or said; null when there is no code"),
  summary: z.string().describe("One sentence for the brand: what the video shows"),
  feedback: z.string().describe("Friendly message to the creator: thanks and, if needed, concrete changes with the times"),
});
export type VideoReviewResult = z.infer<typeof videoReviewSchema>;
