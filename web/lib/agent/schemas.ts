import { z } from "zod";
import type { Outreach } from "../outreach/schemas";
import type { ChatMessage, ChatStep } from "../chat/schemas";

export const PLATFORMS = ["youtube", "tiktok", "instagram", "facebook", "x"] as const;
export const platformSchema = z.enum(PLATFORMS);
export type Platform = z.infer<typeof platformSchema>;

// Schemas the model fills in through the strict `submit_*` tools. Strict tool
// schemas can't have optional keys, so "unknown" is expressed as null.

export const brandProfileSchema = z.object({
  name: z.string(),
  summary: z.string().describe("2-3 sentences: what the brand sells and to whom"),
  products: z.array(z.string()).describe("Key products or product lines"),
  category: z.string(),
  /** What kind of business: decides what a creator gets (parcel, visit, access…) and what success means. */
  businessType: z
    .enum(["physical_product", "local_service", "digital", "events", "other"])
    .describe("physical_product: ships goods; local_service: customers come in (restaurant, salon, hotel, clinic, gym); digital: app, software, online service; events: tickets, festivals, conferences; other"),
  priceSegment: z.enum(["budget", "mid", "premium", "luxury"]),
  audience: z.object({
    description: z.string(),
    ageRange: z.string().describe('e.g. "25-40"'),
    gender: z.enum(["mostly_women", "mostly_men", "mixed"]),
    interests: z.array(z.string()),
  }),
  usp: z.array(z.string()).describe("What sets the brand apart"),
  tone: z.string(),
  aesthetics: z.string(),
  market: z.object({
    country: z.string().describe("Main market, ISO 3166 alpha-2, e.g. PL"),
    language: z.string().describe("Main language, ISO 639-1, e.g. pl"),
  }),
  socials: z.array(z.object({ platform: platformSchema, url: z.string() })),
  competitors: z.array(
    z.object({
      name: z.string(),
      url: z.string().nullable(),
      notes: z.string().describe("Positioning and any known creator collaborations"),
    }),
  ),
  avoid: z.array(z.string()).describe("Topics, claims or creator types to stay away from"),
  regulated: z
    .array(z.enum(["alcohol", "gambling", "supplements", "otc_drugs", "prescription_drugs", "finance", "crypto", "nicotine", "cbd", "children", "political"]))
    .describe("Regulated industries the brand's products fall under (empty if none): alcohol, gambling/betting, food supplements, over-the-counter or prescription medicines, loans/credit/investments, crypto, tobacco/vapes/nicotine, CBD/hemp, products for children, politics"),
});
export type BrandProfile = z.infer<typeof brandProfileSchema>;

export const CAMPAIGN_LABELS = ["safe", "bold", "sales"] as const;
export const CREATOR_TIERS = ["nano", "micro", "mid", "macro"] as const;

export const campaignDraftSchema = z.object({
  name: z.string(),
  label: z.enum(CAMPAIGN_LABELS),
  insight: z.string(),
  mechanic: z.string(),
  platforms: z.array(platformSchema),
  formats: z.array(z.string()),
  creatorProfile: z.string().describe("What kind of creators this campaign needs"),
  creatorTiers: z.array(z.enum(CREATOR_TIERS)),
  hooks: z.array(z.string()).describe("3 opening lines for creator videos"),
  scriptOutline: z.string(),
  kpis: z.array(z.string()),
  budget: z.object({
    currency: z.string().describe("ISO 4217, e.g. PLN"),
    small: z.number(),
    medium: z.number(),
    large: z.number(),
  }),
  timeline: z.string(),
  rationale: z.string().describe("Why this will work for this brand"),
});
export type CampaignDraft = z.infer<typeof campaignDraftSchema>;

export const submitCampaignsSchema = z.object({ campaigns: z.array(campaignDraftSchema) });

export const creatorProfileSchema = z.object({
  platform: platformSchema,
  url: z.string().describe("Profile URL you actually saw in search or tool results"),
  handle: z.string().nullable(),
  followers: z.number().nullable(),
  avgViews: z.number().nullable(),
});

export const creatorDraftSchema = z.object({
  name: z.string(),
  profiles: z.array(creatorProfileSchema),
  country: z.string().nullable(),
  language: z.string().nullable(),
  niche: z.string(),
  tier: z.enum(CREATOR_TIERS),
  evidence: z
    .array(z.object({ url: z.string(), description: z.string() }))
    .describe("Posts or pages that show why this creator fits"),
  whyFit: z.string(),
  estimatedRate: z
    .object({ currency: z.string(), min: z.number(), max: z.number() })
    .nullable()
    .describe("Rough fee per post"),
  risks: z.array(z.string()),
  fitScore: z.number().describe("0-100"),
});
export type CreatorDraft = z.infer<typeof creatorDraftSchema>;

export const submitCreatorsSchema = z.object({ creators: z.array(creatorDraftSchema) });

export const questionsSchema = z.object({
  pattern: z.string().describe("What the rejected items have in common, in one sentence"),
  questions: z.array(
    z.object({
      question: z.string(),
      hint: z.string().nullable(),
      options: z.array(z.string()).describe("2-4 short likely answers to click; the person can also write their own"),
    }),
  ),
});
export type QuestionsResult = z.infer<typeof questionsSchema>;

// ---- Run state (owned by our code, not the model) ----

export type Vote = "up" | "down" | null;

export type Feedback = { vote: Vote; reason: string | null };

/** What the agency's client said on the share page (stage C). */
export type ClientFeedback = { vote: Vote; comment: string | null; at: string };

export type Campaign = CampaignDraft & {
  id: string;
  round: number;
  archived: boolean;
  /** How many more creators the pipeline should find for this campaign. */
  creatorsWanted: number;
  clientFeedback?: ClientFeedback | null;
} & Feedback;

export type VerifiedProfile = z.infer<typeof creatorProfileSchema> & {
  verified: boolean;
  /** From the platform's data (API Direct): median (likes + comments) ÷ followers. */
  engagementRate?: number | null;
  lastPostAt?: string | null;
  country?: string | null;
  checkedAt?: string;
};

export type Creator = Omit<CreatorDraft, "profiles"> & {
  id: string;
  campaignId: string;
  round: number;
  archived: boolean;
  profiles: VerifiedProfile[];
  metricsSource: "youtube_api" | "social_api" | "estimate" | "demo";
  clientFeedback?: ClientFeedback | null;
} & Feedback;

export const RUNNING_STATUSES = ["queued", "analyzing", "campaigns", "creators", "thinking_questions"] as const;
export type RunStatus = (typeof RUNNING_STATUSES)[number] | "review" | "questions" | "error";

export type AgentEvent = {
  at: string;
  kind:
    | "analyze_start"
    | "fetch"
    | "search"
    | "youtube"
    | "brand_done"
    | "campaigns_start"
    | "campaigns_done"
    | "creators_start"
    | "creators_done"
    | "verified"
    | "questions_start"
    | "questions_done"
    | "correction"
    | "round"
    | "error";
  detail?: string;
  count?: number;
};

export type Guidance = { round: number; kind: "answers" | "correction" | "instruction"; text: string };

export type Run = {
  id: string;
  /** Account that started the run (see lib/auth). */
  ownerId?: string;
  /** Agency workspace and client the campaign belongs to. */
  workspaceId?: string;
  clientId?: string;
  locale: "pl" | "en";
  /** Answers to the starting questions in the chat (budget, reward, goal). */
  kickoff?: import("../kickoff").Kickoff;
  /** The person's interface language (e.g. "de"): the AI writes the plan in it. */
  writeIn?: string;
  demo: boolean;
  createdAt: string;
  updatedAt: string;
  input: { url: string; brief: string };
  status: RunStatus;
  error: string | null;
  /** When the app last picked up interrupted work by itself (at most once in 30 minutes). */
  autoResumedAt?: string | null;
  round: number;
  brand: BrandProfile | null;
  /** Campaigns still to be generated in the current round. */
  pendingCampaigns: number;
  campaigns: Campaign[];
  creators: Creator[];
  questions: { pattern: string; items: { id: string; question: string; hint: string | null; options?: string[] }[] } | null;
  guidance: Guidance[];
  events: AgentEvent[];
  /** Stage 2: the negotiator, once the brand hands creators over. */
  outreach?: Outreach | null;
  /** The agency's conversation with the agent about this campaign. */
  chat?: ChatMessage[];
  /** True while the agent is answering in the chat. */
  chatBusy?: boolean;
  /** Steps of the chat turn in progress (cleared when the reply is saved). */
  chatActivity?: ChatStep[] | null;
  /** Client feedback newer than this has not been worked into the plan yet. */
  clientFeedbackAppliedAt?: string | null;
  /** Last time the agency was told about client feedback (throttles notifications). */
  clientNotifiedAt?: string | null;
  /** Budget the agency proposes to the client; the forecast is computed from it (lib/benchmarks/forecast). */
  offer?: { budget: number; currency: string; showToClient: boolean; updatedAt: string } | null;
};

/** Campaigns and creators with client feedback the agent hasn't used yet. */
export function freshClientFeedback(run: Run) {
  const since = run.clientFeedbackAppliedAt ?? "";
  const fresh = <T extends { clientFeedback?: ClientFeedback | null; archived: boolean }>(list: T[]) =>
    list.filter((x) => !x.archived && x.clientFeedback && x.clientFeedback.at > since && (x.clientFeedback.vote || x.clientFeedback.comment));
  return { campaigns: fresh(run.campaigns), creators: fresh(run.creators) };
}

export function isRunning(status: RunStatus) {
  return (RUNNING_STATUSES as readonly string[]).includes(status);
}
