import { randomUUID } from "node:crypto";
import type { ChatCard, ChatMessage } from "./schemas";

export function chatMessage(role: ChatMessage["role"], text: string, cards?: ChatCard[]): ChatMessage {
  return { id: randomUUID().slice(0, 12), role, text, at: new Date().toISOString(), ...(cards?.length ? { cards } : {}) };
}
