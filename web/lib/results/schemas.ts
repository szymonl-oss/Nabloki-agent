export type ResultSnapshot = {
  at: string;
  /** youtube / instagram / tiktok = the platform's data (YouTube API or API Direct); creator = reported by them. */
  source: "youtube" | "instagram" | "tiktok" | "creator" | "shopify";
  views: number | null;
  likes: number | null;
  comments: number | null;
  orders: number | null;
  revenue: number | null;
  currency: string | null;
};

import type { CommentsAnalysis } from "./comments";

export type CollaborationLabel = "ambassador" | "one_off" | "no_repeat";

export type Results = {
  publishedAt: string;
  snapshots: ResultSnapshot[];
  /** Which checkpoints (1, 7, 30 days after publication) were already collected. */
  checkpointsDone: number[];
  statsRequestedAt: string | null;
  invoice: {
    status: "not_needed" | "requested" | "received" | "paid";
    amount: number | null;
    currency: string | null;
    /** Uploaded in the creator's portal; the file itself is in kv "portalFiles". */
    file?: { name: string; type: string; size: number; at: string } | null;
    /** What the agent read from the invoice (amount, account, number), checked by code. */
    reading?: import("../invoices/check").InvoiceReading | null;
  };
  rating: { score: number; label: CollaborationLabel; reasons: string[] } | null;
  /** Affiliate: the commission worked out in code after 30 days (sales from the code and link × the share). */
  commission?: { revenue: number; percent: number; amount: number; currency: string } | null;
  nextOfferDrafted: boolean;
  /** Comment monitoring (YouTube API; fictional in demo). */
  comments?: CommentsAnalysis | null;
};

export type CreatorReport = {
  dealId: string;
  creatorName: string;
  campaignName: string;
  cost: number;
  views: number | null;
  orders: number | null;
  revenue: number | null;
  cpm: number | null; // cost per 1000 views
  cpa: number | null; // cost per order
  roas: number | null; // revenue / cost
  /** The creator's own link: clicks and conversions (sign-ups, bookings, installs). */
  clicks: number | null;
  conversions: number | null;
  costPerConversion: number | null;
  label: CollaborationLabel | null;
};

export type RunReport = {
  currency: string;
  /** What the campaign is measured by: sales, sign-ups/bookings from the links, or reach. */
  goal: "sales" | "signups" | "reach";
  creators: CreatorReport[];
  totals: { cost: number; views: number; orders: number; revenue: number; cpa: number | null; roas: number | null; published: number; clicks: number; conversions: number; costPerConversion: number | null; cpm: number | null };
};
