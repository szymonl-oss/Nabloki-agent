/** Things the person has to click themselves; the chat shows them as cards with buttons. */
export type ChatCard =
  | { kind: "approve_message"; dealId: string; messageId: string; title: string; preview: string }
  | { kind: "approve_contract"; dealId: string; title: string }
  | { kind: "pay_invoice"; dealId: string; title: string; amount: string }
  | { kind: "escalation"; dealId: string; title: string; summary: string }
  | { kind: "link"; title: string; url: string }
  | { kind: "copy"; title: string; text: string }
  | ChoiceCard;

/**
 * A question with answers to click (1, 2, 3… · Other), like a person would ask. "kickoff": the
 * campaign's starting questions; "campaigns": which proposed campaigns fit; "chat": the chat
 * agent asks to clarify (the answer is sent as a message).
 */
export type ChoiceCard = {
  kind: "choice";
  id: string;
  target: "kickoff" | "campaigns" | "chat";
  title: string;
  options: { id: string; label: string; hint?: string }[];
  /** The agent's suggestion, highlighted; "reward"/"goal": worked out from the brand once it's analysed. */
  recommended?: string | null;
  recommendFrom?: "reward" | "goal" | null;
  multi?: boolean;
  other: boolean;
  skip: boolean;
  /** Set once answered: what was chosen, in words. */
  answered?: string | null;
};

export type ChatMessage = {
  id: string;
  role: "user" | "agent";
  text: string;
  at: string;
  cards?: ChatCard[];
  /** What the agent did during this turn, shown as "what the agent did". */
  steps?: string[];
};

/** One step of the turn in progress, shown live in the chat. */
export type ChatStep = { text: string; at: string; done: boolean };
