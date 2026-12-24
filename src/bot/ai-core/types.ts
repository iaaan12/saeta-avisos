import type { BotResponse } from '../responseTypes.js';

export interface JsonSchema {
  type: 'object' | 'string' | 'number' | 'integer' | 'boolean' | 'array';
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
}

export type ToolRole = 'USER' | 'OWNER';

export interface ConversationTurnContext {
  verifiedLocation?: { lat: number; lng: number };
  priorMessages?: AiMessage[];
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: JsonSchema;
  roles: ToolRole[];
  destructive?: boolean;
  confirmationText?: string;
}

export interface NormalizedToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface NormalizedToolResult {
  id: string;
  name: string;
  result: unknown;
}

export interface AiMessage {
  role: 'user' | 'assistant';
  text?: string;
  toolCalls?: NormalizedToolCall[];
  toolResults?: NormalizedToolResult[];
}

export interface ProviderTurnInput {
  systemInstruction: string;
  messages: AiMessage[];
  tools: ToolDefinition[];
}

export interface ProviderTurnOutput {
  text: string;
  toolCalls: NormalizedToolCall[];
  provider: 'gemini' | 'nvidia' | 'cerebras';
}

export interface AiProvider {
  readonly name: 'gemini' | 'nvidia' | 'cerebras';
  generateTurn(input: ProviderTurnInput): Promise<ProviderTurnOutput>;
}

export interface ConversationTurnResult {
  response: BotResponse;
  provider?: 'gemini' | 'nvidia' | 'cerebras';
  turnId: string;
}
