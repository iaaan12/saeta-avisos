export interface TelegramInlineButton {
  text: string;
  url?: string;
  callback_data?: string;
  web_app?: { url: string };
}

export interface TelegramRichResponse {
  text: string;
  parse_mode?: "Markdown" | "MarkdownV2" | "HTML";
  buttons?: TelegramInlineButton[][];
}

export type BotResponse =
  | string
  | string[]
  | TelegramRichResponse
  | TelegramRichResponse[];
