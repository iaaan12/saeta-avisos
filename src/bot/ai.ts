import type { BotResponse } from './responseTypes.js';
import { handleConversationTurn } from './ai-core/orchestrator.js';
import type { ConversationTurnContext } from './ai-core/types.js';

export async function handleUserMessage(chatId: string, text: string, context?: ConversationTurnContext): Promise<BotResponse> {
  return handleConversationTurn(chatId, text, context);
}
