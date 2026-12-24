import TelegramBot, { type Message } from 'node-telegram-bot-api';
import { getEffectiveTelegramToken, loadConfig, validateRuntimeConfig } from '../config/index.js';
import { handleUserMessage } from './ai.js';
import { sendBotResponse } from './sendBotResponse.js';
import {
  approveUser,
  ensureOwner,
  isOwnerChatId,
  markAccessRequestNotified,
  rejectUser,
  requestAccess,
  type TelegramIdentity
} from '../security/access-service.js';
import { cancelPendingAction } from '../security/pending-actions.js';
import { executeConfirmedAction } from './ai-core/tool-executor.js';
import { consumeRateLimit, enqueueChatTurn } from './ai-core/queue.js';
import type { ConversationTurnContext } from './ai-core/types.js';
import { setRuntimeState } from '../storage/index.js';
import { formatProgressiveMessage } from './presentation/presenter.js';
import { startBusWatch } from '../services/internalTrackingService.js';
import { cancelBusWatch } from '../storage/index.js';
import { formatBusWatchResult } from './formatters/internalTrackingFormatter.js';

function identityFromMessage(msg: Message): TelegramIdentity {
  const displayName = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || undefined;
  return {
    chatId: msg.chat.id.toString(),
    username: msg.from?.username,
    displayName
  };
}

async function notifyOwnerAboutRequest(bot: TelegramBot, identity: TelegramIdentity) {
  const ownerChatId = loadConfig().telegramOwnerChatId!;
  const label = identity.displayName || (identity.username ? `@${identity.username}` : 'Usuario sin nombre');
  await sendBotResponse({
    bot,
    chatId: ownerChatId,
    response: formatProgressiveMessage({
      icon: '🔐',
      title: 'Nueva solicitud de acceso',
      facts: [`👤 ${label}`],
      note: 'Elegí qué hacer con esta solicitud.',
      buttons: [[
        { text: 'Autorizar', callback_data: `ACCESS_APPROVE:${identity.chatId}` },
        { text: 'Rechazar', callback_data: `ACCESS_REJECT:${identity.chatId}` }
      ]]
    })
  });
}

async function processConversation(
  bot: TelegramBot,
  chatId: string,
  text: string,
  messageId?: number,
  turnContext?: ConversationTurnContext
) {
  if (!consumeRateLimit(chatId, isOwnerChatId(chatId))) {
    await sendBotResponse({ bot, chatId, response: formatProgressiveMessage({
      icon: '⏳',
      title: 'Necesito un momento',
      facts: ['Recibí varios mensajes seguidos.'],
      note: 'Esperá un minuto y volvé a intentar.'
    }) });
    return;
  }
  try {
      await enqueueChatTurn(chatId, async () => {
      await bot.sendChatAction(chatId, 'typing').catch(() => undefined);
      const processingResponse = formatProgressiveMessage({ icon: '⏳', title: 'Procesando tu consulta', note: 'Un momento…' });
      const processing = await bot.sendMessage(chatId, processingResponse.text, { parse_mode: processingResponse.parse_mode });
      const response = await handleUserMessage(chatId, text, turnContext);
      await sendBotResponse({
        bot,
        chatId,
        response,
        replyToMessageId: messageId,
        editMessageId: processing.message_id
      });
    });
  } catch (error) {
    console.error('[Conversation Error]', error);
    const message = error instanceof Error ? error.message : String(error);
    await sendBotResponse({ bot, chatId, response: formatProgressiveMessage({
      icon: message === 'CHAT_QUEUE_FULL' ? '⏳' : '⚠️',
      title: message === 'CHAT_QUEUE_FULL' ? 'Todavía estoy trabajando' : 'No pude procesar el mensaje',
      facts: [message === 'CHAT_QUEUE_FULL'
        ? 'Hay varias consultas tuyas pendientes.'
        : 'No ejecuté nuevas acciones.'],
      note: message === 'CHAT_QUEUE_FULL' ? 'Esperá a que termine antes de enviar más.' : 'Probá nuevamente en un momento.'
    }) });
  }
}

export async function startBot(options: {
  createBot?: (token: string) => TelegramBot;
} = {}) {
  const config = loadConfig();
  const token = getEffectiveTelegramToken(config);
  if (!token) { console.warn(config.useTelegramTestBot ? 'No TELEGRAM_TEST_BOT_TOKEN' : 'No TELEGRAM_BOT_TOKEN'); return null; }
  const validation = validateRuntimeConfig(config);
  if (!validation.valid) throw new Error(`Configuración inválida: ${validation.errors.join(' ')}`);
  await ensureOwner();

  const bot = options.createBot?.(token) ?? new TelegramBot(token, { polling: true });
  bot.on('polling_error', (error: any) => {
    const message = error?.response?.body?.description || error?.message || String(error);
    console.warn(`[Telegram polling] ${message}`);
    void setRuntimeState('telegram', {
      ok: false,
      failedAt: new Date().toISOString(),
      error: 'polling_error'
    }).catch(() => undefined);
  });

  bot.on('callback_query', async query => {
    const actorChatId = query.from.id.toString();
    const data = query.data ?? '';
    try {
      if (data.startsWith('ACCESS_APPROVE:') || data.startsWith('ACCESS_REJECT:')) {
        if (!isOwnerChatId(actorChatId)) throw new Error('OWNER_REQUIRED');
        const targetChatId = data.split(':')[1];
        if (!targetChatId) throw new Error('INVALID_ACCESS_CALLBACK');
        if (data.startsWith('ACCESS_APPROVE:')) {
          await approveUser(actorChatId, targetChatId);
          await bot.answerCallbackQuery(query.id, { text: 'Usuario autorizado.' });
          await sendBotResponse({ bot, chatId: targetChatId, response: formatProgressiveMessage({
            icon: '✅', title: 'Acceso autorizado', facts: ['Ya podés hablar conmigo normalmente.']
          }) }).catch(() => undefined);
        } else {
          await rejectUser(actorChatId, targetChatId);
          await bot.answerCallbackQuery(query.id, { text: 'Solicitud rechazada.' });
          await sendBotResponse({ bot, chatId: targetChatId, response: formatProgressiveMessage({
            icon: '🚫', title: 'Solicitud rechazada', facts: ['No tenés acceso al asistente.']
          }) }).catch(() => undefined);
        }
        return;
      }
      if (data.startsWith('AI_CONFIRM:')) {
        const actionId = data.slice('AI_CONFIRM:'.length);
        const execution = await executeConfirmedAction(actionId, actorChatId);
        await bot.answerCallbackQuery(query.id, { text: 'Acción confirmada.' });
        await sendBotResponse({ bot, chatId: actorChatId, response: execution.richResponse ?? 'Acción realizada correctamente.' });
        return;
      }
      if (data.startsWith('AI_CANCEL:')) {
        const actionId = data.slice('AI_CANCEL:'.length);
        await cancelPendingAction(actionId, actorChatId);
        await bot.answerCallbackQuery(query.id, { text: 'Acción cancelada.' });
        await sendBotResponse({ bot, chatId: actorChatId, response: formatProgressiveMessage({
          icon: '↩️', title: 'Acción cancelada', facts: ['No se modificó nada.']
        }) });
        return;
      }
      if (data === 'AI_ACTION:PLANB' || data === 'AI_ACTION:PLANB_ALTERNATIVES') {
        await bot.answerCallbackQuery(query.id);
        await processConversation(bot, actorChatId, 'Quiero que busques y expliques las mejores alternativas de Plan B disponibles.');
        return;
      }
      if (data.startsWith('BUS_WATCH_START:')) {
        const [, codLinea, interno] = data.split(':');
        if (!codLinea || !interno) throw new Error('INVALID_BUS_WATCH_CALLBACK');
        const result = await startBusWatch(actorChatId, codLinea, interno);
        await bot.answerCallbackQuery(query.id, { text: result.success ? 'Seguimiento activado.' : 'Necesito completar un dato.' });
        await sendBotResponse({ bot, chatId: actorChatId, response: formatBusWatchResult(result) });
        return;
      }
      if (data.startsWith('BUS_WATCH_CANCEL:')) {
        const watchId = data.slice('BUS_WATCH_CANCEL:'.length);
        const cancelled = await cancelBusWatch(watchId, actorChatId);
        await bot.answerCallbackQuery(query.id, { text: cancelled ? 'Seguimiento cancelado.' : 'El seguimiento ya no estaba activo.' });
        await sendBotResponse({ bot, chatId: actorChatId, response: formatProgressiveMessage({
          icon: cancelled ? '↩️' : 'ℹ️',
          title: cancelled ? 'Seguimiento cancelado' : 'El seguimiento ya terminó',
          facts: [cancelled ? 'No recibirás el aviso de ese interno.' : 'No había nada activo para cancelar.']
        }) });
        return;
      }
      await bot.answerCallbackQuery(query.id, { text: 'Acción no disponible.' });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const text = message.includes('EXPIRED') ? 'La confirmación venció.' : 'No pude completar esa acción.';
      await bot.answerCallbackQuery(query.id, { text }).catch(() => undefined);
      await sendBotResponse({ bot, chatId: actorChatId, response: formatProgressiveMessage({
        icon: '⚠️',
        title: message.includes('EXPIRED') ? 'La confirmación venció' : 'No pude completar la acción',
        note: message.includes('EXPIRED') ? 'Volvé a pedirla para generar una nueva.' : 'Probá nuevamente en un momento.'
      }) }).catch(() => undefined);
    }
  });

  bot.on('message', async msg => {
    if (!msg.text && !msg.location) return;
    const identity = identityFromMessage(msg);
    try {
      const access = await requestAccess(identity);
      if (!access.authorized) {
        await sendBotResponse({ bot, chatId: identity.chatId, response: formatProgressiveMessage({
          icon: '🔐', title: 'Acceso pendiente', facts: ['El propietario debe aprobar tu solicitud.'], note: 'Te avisaré cuando haya una decisión.'
        }) });
        if (access.shouldNotifyOwner) {
          try {
            await notifyOwnerAboutRequest(bot, identity);
            await markAccessRequestNotified(identity.chatId);
          } catch {
            await sendBotResponse({ bot, chatId: identity.chatId, response: formatProgressiveMessage({
              icon: '⚠️', title: 'No pude avisar al propietario', facts: ['Tu solicitud sigue pendiente.'], note: 'Volvé a intentar más tarde.'
            }) });
          }
        }
        return;
      }
      if (msg.location) {
        const text = `Acabo de compartir mi ubicación GPS desde Telegram. Procesala con la herramienta correspondiente. Coordenadas: ${msg.location.latitude}, ${msg.location.longitude}.`;
        await processConversation(bot, identity.chatId, text, msg.message_id, {
          verifiedLocation: { lat: msg.location.latitude, lng: msg.location.longitude }
        });
        return;
      }
      const text = /^\/start\b/i.test(msg.text ?? '')
        ? 'Acabo de iniciar el bot. Saludame, explicame brevemente qué podés hacer y guiame conversando sin pedirme comandos.'
        : msg.text!;
      await processConversation(bot, identity.chatId, text, msg.message_id);
    } catch {
      await sendBotResponse({ bot, chatId: identity.chatId, response: formatProgressiveMessage({
        icon: '⚠️', title: 'No pude verificar tu acceso', note: 'Probá nuevamente en un momento.'
      }) }).catch(() => undefined);
    }
  });

  console.log(`Telegram Bot conversacional iniciado (${config.useTelegramTestBot ? 'test' : 'production'}).`);
  await setRuntimeState('telegram', {
    ok: true,
    startedAt: new Date().toISOString(),
    mode: config.useTelegramTestBot ? 'test' : 'production'
  }).catch(() => undefined);
  return bot;
}
