import TelegramBot from 'node-telegram-bot-api';
import { redactSecretsForOutput } from '../security/redaction.js';
import { BotResponse, TelegramRichResponse } from './responseTypes.js';
import { formatConversationalMessage, telegramHtmlToPlainText } from './presentation/presenter.js';

interface SendBotResponseOptions {
  bot: TelegramBot;
  chatId: number | string;
  response: BotResponse;
  replyToMessageId?: number;
  editMessageId?: number;
}

export async function sendBotResponse({
  bot,
  chatId,
  response,
  replyToMessageId,
  editMessageId
}: SendBotResponseOptions): Promise<void> {
  const responses: TelegramRichResponse[] = [];

  if (typeof response === 'string') {
    responses.push({ text: response });
  } else if (Array.isArray(response)) {
    for (const item of response) {
      if (typeof item === 'string') {
        responses.push({ text: item });
      } else {
        responses.push(item);
      }
    }
  } else {
    responses.push(response);
  }

  for (let i = 0; i < responses.length; i++) {
    const source = responses[i];
    const redactedText = redactSecretsForOutput(source.text);
    const res = source.parse_mode
      ? { ...source, text: redactedText }
      : { ...formatConversationalMessage(redactedText), buttons: source.buttons };
    const safeText = res.text;
    
    // Only try to edit the first message, subsequent ones are new messages
    const isFirst = i === 0;
    const currentEditMessageId = isFirst ? editMessageId : undefined;

    const options: any = {};
    if (replyToMessageId && !currentEditMessageId) {
      options.reply_to_message_id = replyToMessageId;
    }
    if (res.parse_mode) {
      options.parse_mode = res.parse_mode;
    }
    if (res.buttons && res.buttons.length > 0) {
      options.reply_markup = { inline_keyboard: res.buttons };
    }

    try {
      if (currentEditMessageId) {
        await bot.editMessageText(safeText, {
          chat_id: chatId,
          message_id: currentEditMessageId,
          parse_mode: res.parse_mode as any,
          reply_markup: options.reply_markup as any
        });
      } else {
        await bot.sendMessage(chatId, safeText, options);
      }
    } catch (error: any) {
      console.warn(`[sendBotResponse] Warning: ${error.message}`);
      if (String(error.message).toLowerCase().includes('message is not modified')) continue;
      
      const fallbackOptions: any = {};
      if (replyToMessageId) fallbackOptions.reply_to_message_id = replyToMessageId;
      if (res.buttons && res.buttons.length > 0) {
        fallbackOptions.reply_markup = { inline_keyboard: res.buttons };
      }

      const plainText = res.parse_mode === 'HTML' ? telegramHtmlToPlainText(safeText) : safeText;
      if (currentEditMessageId) {
        try {
          await bot.editMessageText(plainText, {
            chat_id: chatId,
            message_id: currentEditMessageId,
            reply_markup: fallbackOptions.reply_markup as any
          });
          continue;
        } catch {
          // El mensaje original puede haber desaparecido; enviamos una única respuesta nueva.
        }
      }
      await bot.sendMessage(chatId, plainText, fallbackOptions);
    }
  }
}
