import type { AgentEvent, BrandProfile, Campaign, CampaignDraft, Creator, CreatorDraft, Guidance, QuestionsResult } from "./schemas";

export type Emit = (event: Omit<AgentEvent, "at">) => void | Promise<void>;
export type Locale = "pl" | "en";

export type FeedbackItem<T> = { item: T; reason: string | null };

export type CampaignContext = {
  locale: Locale;
  brand: BrandProfile;
  count: number;
  /** Campaigns that stay on the board; new ones must differ from them. */
  existing: Campaign[];
  liked: Campaign[];
  disliked: FeedbackItem<Campaign>[];
  guidance: Guidance[];
};

export type CreatorContext = {
  locale: Locale;
  brand: BrandProfile;
  campaign: Campaign;
  count: number;
  liked: Creator[];
  disliked: FeedbackItem<Creator>[];
  /** Names and profile URLs already shown, which must not be suggested again. */
  exclude: string[];
  guidance: Guidance[];
  /** Proven ambassadors from this brand's earlier campaigns. */
  ambassadors?: { name: string; profileUrls: string[]; reasons: string[] }[];
  /** The agency, for its social data allowance (API Direct). */
  workspaceId?: string | null;
};

export type QuestionsContext = {
  locale: Locale;
  brand: BrandProfile;
  dislikedCampaigns: FeedbackItem<Campaign>[];
  dislikedCreators: FeedbackItem<Creator>[];
  guidance: Guidance[];
};

/** The strategist's thinking steps. Implemented by Claude and by the demo engine. */
export interface Engine {
  analyzeBrand(input: { locale: Locale; url: string; brief: string }, emit: Emit): Promise<BrandProfile>;
  applyCorrection(input: { locale: Locale; brand: BrandProfile; correction: string }, emit: Emit): Promise<BrandProfile>;
  generateCampaigns(ctx: CampaignContext, emit: Emit): Promise<CampaignDraft[]>;
  findCreators(ctx: CreatorContext, emit: Emit): Promise<CreatorDraft[]>;
  generateQuestions(ctx: QuestionsContext, emit: Emit): Promise<QuestionsResult>;
}

export class AgentError extends Error {
  constructor(
    public code: "refusal" | "no_result" | "max_tokens" | "api",
    message?: string,
  ) {
    super(message ?? code);
  }
}
