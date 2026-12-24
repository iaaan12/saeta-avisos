import type { TelegramInlineButton, TelegramRichResponse } from '../responseTypes.js';

export interface PublicLineInput {
  code?: string | null;
  description?: string | null;
}

export interface ProgressiveMessageInput {
  icon?: string;
  title: string;
  subtitle?: string;
  facts?: string[];
  note?: string;
  warning?: string;
  buttons?: TelegramInlineButton[][];
}

export function escapeTelegramHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function getPublicLineLabel({ code, description }: PublicLineInput): string {
  const cleanCode = String(code ?? '').trim();
  let cleanDescription = String(description ?? '').trim();

  if (cleanDescription && cleanCode && cleanDescription !== cleanCode) {
    const escapedCode = escapeRegExp(cleanCode);
    cleanDescription = cleanDescription
      .replace(new RegExp(`^${escapedCode}\\s*[-–—:]\\s*`, 'i'), '')
      .replace(new RegExp(`\\s*\\(${escapedCode}\\)\\s*$`, 'i'), '')
      .replace(new RegExp(`\\s*[-–—:]\\s*${escapedCode}\\s*$`, 'i'), '')
      .trim();
  }

  return cleanDescription || cleanCode || 'Línea sin identificar';
}

export function recurringAlertHint(lineLabel: string): string {
  return `Consulta única · Para avisos recurrentes: “Avisame cuando se acerque la ${lineLabel}”.`;
}

function hasLeadingEmoji(value: string): boolean {
  return /^\p{Extended_Pictographic}/u.test(value.trim());
}

export function normalizeConversationalMarkdown(value: string): string {
  return value
    .replace(/(^|\n)[ \t]*\*[ \t]+/g, '$1• ')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=$|[\s).,;:!?])/g, '$1$2')
    .replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s).,;:!?])/g, '$1$2');
}

export function formatProgressiveMessage(input: ProgressiveMessageInput): TelegramRichResponse {
  const title = escapeTelegramHtml(input.title.trim());
  const icon = input.icon?.trim();
  const lines = [`${icon ? `${escapeTelegramHtml(icon)} ` : ''}<b>${title}</b>`];

  if (input.subtitle?.trim()) {
    lines.push(`<b>${escapeTelegramHtml(input.subtitle.trim())}</b>`);
  }

  const facts = (input.facts ?? []).filter(value => value.trim()).slice(0, 3);
  if (facts.length > 0) {
    lines.push('', ...facts.map(value => escapeTelegramHtml(value.trim())));
  }

  if (input.warning?.trim()) {
    lines.push('', `⚠️ ${escapeTelegramHtml(input.warning.trim())}`);
  }

  if (input.note?.trim()) {
    lines.push('', `<i>${escapeTelegramHtml(input.note.trim())}</i>`);
  }

  return {
    text: lines.join('\n'),
    parse_mode: 'HTML',
    buttons: input.buttons
  };
}

export function formatConversationalMessage(text: string): TelegramRichResponse {
  const lines = normalizeConversationalMarkdown(text).replace(/\r\n/g, '\n').split('\n');
  const firstIndex = lines.findIndex(line => line.trim().length > 0);
  if (firstIndex === -1) {
    return formatProgressiveMessage({ icon: '💬', title: 'No pude formular una respuesta útil' });
  }

  const first = lines[firstIndex].trim();
  const rest = lines.slice(firstIndex + 1).join('\n').trim();
  const heading = `${hasLeadingEmoji(first) ? '' : '💬 '}<b>${escapeTelegramHtml(first)}</b>`;
  return {
    text: rest ? `${heading}\n\n${escapeTelegramHtml(rest)}` : heading,
    parse_mode: 'HTML'
  };
}

export function telegramHtmlToPlainText(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}
