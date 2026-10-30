/** Things the person has to click themselves; the chat shows them as cards with buttons. */
export type ChatCard =
  | { kind: "approve_message"; dealId: string; messageId: string; title: string; preview: string }
  | { kind: "approve_contract"; dealId: string; title: string }
  | { kind: "pay_invoice"; dealId: string; title: string; amount: string }
  | { kind: "escalation"; dealId: string; title: string; summary: string }
  | { kind: "link"; title: string; url: string }
  | { kind: "copy"; title: string; text: string };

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
