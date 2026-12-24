import crypto from 'crypto';
import { GoogleGenAI, Type } from '@google/genai';
import { loadConfig } from '../../config/index.js';
import type { AiMessage, AiProvider, JsonSchema, ProviderTurnInput, ProviderTurnOutput } from './types.js';

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label}_TIMEOUT`)), timeoutMs);
    promise.then(
      value => { clearTimeout(timer); resolve(value); },
      error => { clearTimeout(timer); reject(error); }
    );
  });
}

function toGeminiSchema(schema: JsonSchema): any {
  const typeMap = {
    object: Type.OBJECT,
    string: Type.STRING,
    number: Type.NUMBER,
    integer: Type.INTEGER,
    boolean: Type.BOOLEAN,
    array: Type.ARRAY
  } as const;
  return {
    type: typeMap[schema.type],
    description: schema.description,
    properties: schema.properties
      ? Object.fromEntries(Object.entries(schema.properties).map(([key, value]) => [key, toGeminiSchema(value)]))
      : undefined,
    required: schema.required,
    items: schema.items ? toGeminiSchema(schema.items) : undefined
  };
}

export function toGeminiContents(messages: AiMessage[]): any[] {
  const contents: any[] = [];
  for (const message of messages) {
    const parts: any[] = [];
    if (message.text) parts.push({ text: message.text });
    for (const call of message.toolCalls ?? []) {
      parts.push({ functionCall: { name: call.name, args: call.args } });
    }
    for (const result of message.toolResults ?? []) {
      parts.push({ functionResponse: { name: result.name, response: result.result } });
    }
    if (parts.length > 0) contents.push({ role: message.role === 'assistant' ? 'model' : 'user', parts });
  }
  return contents;
}

export class GeminiProvider implements AiProvider {
  readonly name = 'gemini' as const;
  private readonly client: GoogleGenAI;

  constructor(private readonly apiKey: string, private readonly model: string, private readonly timeoutMs: number) {
    this.client = new GoogleGenAI({ apiKey });
  }

  async generateTurn(input: ProviderTurnInput): Promise<ProviderTurnOutput> {
    if (process.env.AI_TEST_MODE === 'true') throw new Error('GEMINI_DISABLED_IN_TEST_MODE');
    const request = this.client.models.generateContent({
      model: this.model,
      contents: toGeminiContents(input.messages),
      config: {
        systemInstruction: input.systemInstruction,
        temperature: 0.3,
        tools: [{
          functionDeclarations: input.tools.map(tool => ({
            name: tool.name,
            description: tool.description,
            parameters: toGeminiSchema(tool.parameters)
          }))
        }]
      }
    });
    const response = await withTimeout(request, this.timeoutMs, 'GEMINI');
    return {
      text: response.text ?? '',
      toolCalls: (response.functionCalls ?? []).map(call => ({
        id: crypto.randomUUID(),
        name: call.name ?? 'UNKNOWN_TOOL',
        args: (call.args ?? {}) as Record<string, unknown>
      })),
      provider: this.name
    };
  }
}

export function toNvidiaMessages(systemInstruction: string, messages: AiMessage[]): any[] {
  const result: any[] = [{ role: 'system', content: systemInstruction }];
  for (const message of messages) {
    if (message.role === 'assistant') {
      result.push({
        role: 'assistant',
        content: message.text || null,
        tool_calls: message.toolCalls?.length
          ? message.toolCalls.map(call => ({
              id: call.id,
              type: 'function',
              function: { name: call.name, arguments: JSON.stringify(call.args) }
            }))
          : undefined
      });
      continue;
    }
    if (message.text) result.push({ role: 'user', content: message.text });
    for (const toolResult of message.toolResults ?? []) {
      result.push({
        role: 'tool',
        tool_call_id: toolResult.id,
        name: toolResult.name,
        content: JSON.stringify(toolResult.result)
      });
    }
  }
  return result;
}

export class NvidiaProvider implements AiProvider {
  readonly name = 'nvidia' as const;

  constructor(private readonly apiKey: string, private readonly model: string, private readonly timeoutMs: number) {}

  async generateTurn(input: ProviderTurnInput): Promise<ProviderTurnOutput> {
    const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: this.model,
        messages: toNvidiaMessages(input.systemInstruction, input.messages),
        tools: input.tools.map(tool => ({
          type: 'function',
          function: {
            name: tool.name,
            description: tool.description,
            parameters: tool.parameters
          }
        })),
        temperature: 0.3
      }),
      signal: AbortSignal.timeout(this.timeoutMs)
    });
    if (!response.ok) throw new Error(`NVIDIA_HTTP_${response.status}`);
    const data = await response.json() as any;
    const message = data.choices?.[0]?.message;
    if (!message) throw new Error('NVIDIA_EMPTY_RESPONSE');
    return {
      text: typeof message.content === 'string' ? message.content : '',
      toolCalls: (message.tool_calls ?? []).map((call: any) => {
        let args: Record<string, unknown> = {};
        try { args = JSON.parse(call.function?.arguments ?? '{}'); } catch { args = {}; }
        return {
          id: String(call.id || crypto.randomUUID()),
          name: String(call.function?.name || 'UNKNOWN_TOOL'),
          args
        };
      }),
      provider: this.name
    };
  }
}

export class CerebrasProvider implements AiProvider {
  readonly name = 'cerebras' as const;

  constructor(private readonly apiKey: string, private readonly model: string, private readonly timeoutMs: number) {}

  async generateTurn(input: ProviderTurnInput): Promise<ProviderTurnOutput> {
    const payload: Record<string, unknown> = {
      model: this.model,
      messages: toNvidiaMessages(input.systemInstruction, input.messages),
      temperature: 0.3
    };
    if (input.tools.length > 0) {
      payload.tools = input.tools.map(tool => ({
        type: 'function',
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters
        }
      }));
    }
    const response = await fetch('https://api.cerebras.ai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(this.timeoutMs)
    });
    if (!response.ok) throw new Error(`CEREBRAS_HTTP_${response.status}`);
    const data = await response.json() as any;
    const message = data.choices?.[0]?.message;
    if (!message) throw new Error('CEREBRAS_EMPTY_RESPONSE');
    return {
      text: typeof message.content === 'string' ? message.content : '',
      toolCalls: (message.tool_calls ?? []).map((call: any) => {
        let args: Record<string, unknown> = {};
        try { args = JSON.parse(call.function?.arguments ?? '{}'); } catch { args = {}; }
        return {
          id: String(call.id || crypto.randomUUID()),
          name: String(call.function?.name || 'UNKNOWN_TOOL'),
          args
        };
      }),
      provider: this.name
    };
  }
}

export function createProvider(name: 'gemini' | 'nvidia' | 'cerebras'): AiProvider {
  const config = loadConfig();
  if (name === 'gemini') {
    if (!config.geminiApiKey) throw new Error('GEMINI_NOT_CONFIGURED');
    return new GeminiProvider(config.geminiApiKey, config.geminiModel, config.aiTimeoutMs);
  }
  if (name === 'cerebras') {
    if (!config.cerebrasApiKey) throw new Error('CEREBRAS_NOT_CONFIGURED');
    return new CerebrasProvider(config.cerebrasApiKey, config.cerebrasModel, config.aiTimeoutMs);
  }
  if (!config.nvidiaApiKey) throw new Error('NVIDIA_NOT_CONFIGURED');
  return new NvidiaProvider(config.nvidiaApiKey, config.nvidiaModel, config.aiTimeoutMs);
}
