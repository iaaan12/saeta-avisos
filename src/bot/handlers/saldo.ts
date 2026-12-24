import TelegramBot from 'node-telegram-bot-api';
import { normalizeCardNumber, maskCardNumber } from '../../utils/masking.js';
import { loadConfig } from '../../config/index.js';
import { 
  startSaldoCaptchaSession, 
  consultarSaldoTarjeta, 
  SaetaSaldoResponse 
} from '../../saeta-client/saldo.js';
import { 
  createPendingSaldoQuery, 
  getLatestPendingSaldoQuery, 
  deletePendingSaldoQuery,
  cancelPendingSaldoQuery
} from '../../storage/pendingSaldoQueries.js';
import { logSaldoQuery } from '../../storage/saldoQueryLog.js';
import { getUserCards, saveUserCard, deleteUserCard } from '../../services/cardsService.js';
import { getUserManualBalances, saveUserManualBalance } from '../../services/saldoManualService.js';

const config = loadConfig();

export function formatSaldoResponse(response: SaetaSaldoResponse): string {
  let text = `💳 *Tarjeta SAETA*\n\n`;
  text += `*Número:* ${maskCardNumber(response.numeroTarjeta)}\n`;
  text += `*Tipo:* ${response.tipoTarjeta}\n`;
  
  if (response.estadoTarjeta === 'ACTIVA') {
    text += `*Estado:* ${response.estadoTarjeta}\n\n`;
  } else {
    text += `⚠️ *Estado:* ${response.estadoTarjeta}\n\n`;
  }

  for (const saldo of response.saldos) {
    text += `*${saldo.label}:* ${saldo.value}\n`;
  }

  text += `\n*Última actualización:* ${response.fechaSaldo}\n`;

  if (response.mensaje) {
    text += `\n💬 _${response.mensaje}_\n`;
  }

  return text;
}

export async function handleSaldoCommand(bot: TelegramBot, chatId: string, args: string[]) {
  if (!config.enableSaldoAutomatico) {
    await bot.sendMessage(chatId, `La consulta automática está desactivada temporalmente por medidas de seguridad de SAETA.\n\nPodés consultar tu saldo en la web oficial:\n🔗 https://salta.miredbus.com.ar/\n\nLuego, usá \`/setsaldo MONTO\` para guardarlo acá y que yo te lo recuerde.`, { parse_mode: 'Markdown' });
    return;
  }

  let numero = args[0];
  
  if (!numero) {
    const cards = await getUserCards(chatId);
    if (cards.length === 0) {
      await bot.sendMessage(chatId, 'No tenés tarjetas guardadas. Usá `/saldo NUMERO`.', { parse_mode: 'Markdown' });
      return;
    } else if (cards.length === 1) {
      numero = cards[0].numeroTarjeta;
    } else {
      let msg = '💳 *Tus tarjetas guardadas:*\n\n';
      cards.forEach((c: any, idx: number) => {
        msg += `${idx + 1}. ${maskCardNumber(c.numeroTarjeta)}${c.alias ? ` — ${c.alias}` : ''}\n`;
      });
      msg += '\nPara consultar enviá:\n`/saldo NUMERO`';
      await bot.sendMessage(chatId, msg, { parse_mode: 'Markdown' });
      return;
    }
  }

  let normalized: string;
  try {
    normalized = normalizeCardNumber(numero);
  } catch (err: any) {
    await bot.sendMessage(chatId, err.message);
    return;
  }

  const waitMsg = await bot.sendMessage(chatId, 'Creando sesión con MiRedBus...');
  
  try {
    const session = await startSaldoCaptchaSession();
    
    await createPendingSaldoQuery({
      telegramChatId: chatId,
      numeroTarjeta: normalized,
      sessionCookie: session.sessionCookie,
      captchaCacheKey: session.captchaCacheKey,
      ttlMinutes: 5
    });

    await bot.deleteMessage(chatId, waitMsg.message_id);
    
    await bot.sendPhoto(chatId, session.captchaImageBuffer, {
      caption: `💳 *Consulta de saldo SAETA*\n\nTarjeta: ${maskCardNumber(normalized)}\n\nResolvé el captcha de la imagen y respondé:\n\`/captcha CODIGO\`\n\n_La consulta vence en 5 minutos. Podés cancelarla con /cancelarsaldo._`,
      parse_mode: 'Markdown'
    });

  } catch (err: any) {
    console.error('Error starting saldo session:', err);
    await bot.editMessageText('No pude contactar a MiRedBus o generar el captcha. Intentá más tarde.', {
      chat_id: chatId,
      message_id: waitMsg.message_id
    });
  }
}

export async function handleCaptchaCommand(bot: TelegramBot, chatId: string, args: string[]) {
  if (!config.enableSaldoAutomatico) {
    await bot.sendMessage(chatId, 'La consulta automática de saldo está deshabilitada.', { parse_mode: 'Markdown' });
    return;
  }

  const code = args[0];
  if (!code) {
    await bot.sendMessage(chatId, 'Por favor, ingresá el código: `/captcha CODIGO`', { parse_mode: 'Markdown' });
    return;
  }

  const query = await getLatestPendingSaldoQuery(chatId);
  
  if (!query) {
    await bot.sendMessage(chatId, 'No tenés una consulta pendiente. Usá `/saldo NUMERO`.', { parse_mode: 'Markdown' });
    return;
  }

  if (query.expiresAt < new Date()) {
    await deletePendingSaldoQuery(query.id);
    await bot.sendMessage(chatId, 'El captcha venció. Pedí uno nuevo con `/saldo`.', { parse_mode: 'Markdown' });
    return;
  }

  const waitMsg = await bot.sendMessage(chatId, 'Consultando saldo...');

  try {
    const response = await consultarSaldoTarjeta({
      numeroTarjeta: query.numeroTarjeta,
      captcha: code,
      sessionCookie: query.sessionCookie
    });

    await logSaldoQuery({
      telegramChatId: chatId,
      numeroMasked: maskCardNumber(query.numeroTarjeta),
      success: response.error === 0,
      estadoTarjeta: response.estadoTarjeta,
      tipoTarjeta: response.tipoTarjeta,
      fechaSaldo: response.fechaSaldo,
      errorMessage: response.error !== 0 ? response.mensaje || 'Error devuelto por la API' : undefined
    });

    if (response.error !== 0) {
      const errorMsg = response.mensaje || 'Captcha incorrecto o tarjeta inválida.';
      await bot.editMessageText(`No pude consultar el saldo.\n\nMensaje: ${errorMsg}\n\nPedí un captcha nuevo con /saldo.`, {
        chat_id: chatId,
        message_id: waitMsg.message_id
      });
      return;
    }

    const text = formatSaldoResponse(response);
    await bot.editMessageText(text, {
      chat_id: chatId,
      message_id: waitMsg.message_id,
      parse_mode: 'Markdown'
    });

  } catch (err: any) {
    console.error('Error in consultarSaldoTarjeta:', err);
    await logSaldoQuery({
      telegramChatId: chatId,
      numeroMasked: maskCardNumber(query.numeroTarjeta),
      success: false,
      errorMessage: err.message
    });
    
    await bot.editMessageText('No pude consultar el saldo. Intentá más tarde.', {
      chat_id: chatId,
      message_id: waitMsg.message_id
    });
  } finally {
    await deletePendingSaldoQuery(query.id);
  }
}

export async function handleGuardarTarjetaCommand(bot: TelegramBot, chatId: string, args: string[]) {
  const numero = args[0];
  const alias = args.slice(1).join(' ');

  if (!numero) {
    await bot.sendMessage(chatId, 'Uso: `/guardarTarjeta NUMERO [Alias]`', { parse_mode: 'Markdown' });
    return;
  }

  try {
    const normalized = await saveUserCard(chatId, numero, alias || undefined);
    await bot.sendMessage(chatId, `Guardé la tarjeta ${maskCardNumber(normalized)}.`);
  } catch (err: any) {
    await bot.sendMessage(chatId, err.message);
  }
}

export async function handleMisTarjetasCommand(bot: TelegramBot, chatId: string) {
  const cards = await getUserCards(chatId);
  if (cards.length === 0) {
    await bot.sendMessage(chatId, 'No tenés tarjetas guardadas.');
    return;
  }

  let msg = '💳 *Tus tarjetas guardadas:*\n\n';
  cards.forEach((c: any, idx: number) => {
    msg += `${idx + 1}. ${maskCardNumber(c.numeroTarjeta)}${c.alias ? ` — ${c.alias}` : ''}\n`;
  });
  if (config.enableSaldoAutomatico) {
    msg += '\nPara consultar enviá:\n`/saldo NUMERO`';
  } else {
    msg += '\nConsultá el saldo en la web y anotalo con `/setsaldo MONTO`';
  }

  await bot.sendMessage(chatId, msg, { parse_mode: 'Markdown' });
}

export async function handleBorrarTarjetaCommand(bot: TelegramBot, chatId: string, args: string[]) {
  const numero = args[0];
  if (!numero) {
    await bot.sendMessage(chatId, 'Uso: `/borrarTarjeta NUMERO`', { parse_mode: 'Markdown' });
    return;
  }

  try {
    const result = await deleteUserCard(chatId, numero);
    if (result.deletedCount > 0) {
      await bot.sendMessage(chatId, `Eliminé la tarjeta ${maskCardNumber(result.normalized)}.`);
    } else {
      await bot.sendMessage(chatId, `No tenías la tarjeta ${maskCardNumber(result.normalized)} guardada.`);
    }
  } catch (err: any) {
    await bot.sendMessage(chatId, err.message);
  }
}

export async function handleCancelarSaldoCommand(bot: TelegramBot, chatId: string) {
  if (!config.enableSaldoAutomatico) {
    await bot.sendMessage(chatId, 'La consulta automática de saldo está deshabilitada.');
    return;
  }
  await cancelPendingSaldoQuery(chatId);
  await bot.sendMessage(chatId, 'Consulta de saldo cancelada.');
}

// NUEVOS COMANDOS MANUALES

export async function handleSetSaldoCommand(bot: TelegramBot, chatId: string, args: string[]) {
  const amountStr = args[0];
  const targetCard = args.slice(1).join(' ');

  if (!amountStr) {
    await bot.sendMessage(chatId, 'Uso: `/setsaldo MONTO [NUMERO o ALIAS]`\nEjemplo: `/setsaldo 2500`', { parse_mode: 'Markdown' });
    return;
  }

  const amount = parseFloat(amountStr.replace('$', '').replace(',', '.'));
  if (isNaN(amount)) {
    await bot.sendMessage(chatId, 'El monto ingresado no es válido. Ingresá números, ej: `/setsaldo 1500.50`', { parse_mode: 'Markdown' });
    return;
  }

  try {
    const result = await saveUserManualBalance(chatId, amount, targetCard);
    await bot.sendMessage(chatId, `✅ Saldo de $${amount.toFixed(2)} guardado para la tarjeta ${result.alias ? result.alias : maskCardNumber(result.numeroTarjeta)}.`);
  } catch (err: any) {
    if (err.message === 'NO_CARDS') {
      await bot.sendMessage(chatId, 'No tenés tarjetas guardadas. Usá `/guardarTarjeta NUMERO` primero.', { parse_mode: 'Markdown' });
    } else if (err.message === 'MULTIPLE_CARDS_SPECIFY_ONE') {
      await bot.sendMessage(chatId, 'Tenés varias tarjetas guardadas. Especificá cuál querés actualizar:\n`/setsaldo MONTO NUMERO_O_ALIAS`', { parse_mode: 'Markdown' });
    } else if (err.message === 'CARD_NOT_FOUND') {
      await bot.sendMessage(chatId, `No encontré ninguna tarjeta con el alias o número "${targetCard}".`, { parse_mode: 'Markdown' });
    } else {
      await bot.sendMessage(chatId, `Error: ${err.message}`, { parse_mode: 'Markdown' });
    }
  }
}

export async function handleMiSaldoCommand(bot: TelegramBot, chatId: string) {
  const cards = await getUserManualBalances(chatId);
  if (cards.length === 0) {
    await bot.sendMessage(chatId, 'No tenés tarjetas guardadas. Usá `/guardarTarjeta NUMERO` primero.', { parse_mode: 'Markdown' });
    return;
  }

  let msg = '💳 *Tus Saldos Guardados*\n\n';
  const now = new Date();

  for (const c of cards) {
    msg += `*${c.alias || maskCardNumber(c.numeroTarjeta)}*\n`;
    if (c.saldoManual !== null && c.fechaSaldoManual) {
      msg += `💰 Saldo: $${c.saldoManual.toFixed(2)}\n`;
      const daysOld = Math.floor((now.getTime() - c.fechaSaldoManual.getTime()) / (1000 * 3600 * 24));
      
      const dateStr = c.fechaSaldoManual.toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });
      msg += `📅 Fecha: ${dateStr}\n`;
      
      if (daysOld >= 7) {
        msg += `⚠️ _Dato muy antiguo (+${daysOld} días)_\n`;
      }
    } else {
      msg += `_Sin saldo registrado_\n`;
    }
    msg += `\n`;
  }

  msg += 'Podés actualizar tus saldos con `/setsaldo MONTO`';
  await bot.sendMessage(chatId, msg, { parse_mode: 'Markdown' });
}

export async function handleSaldoRecordatorioCommand(bot: TelegramBot, chatId: string) {
  const msg = `
💡 *Recordatorio de Saldo*

Te sugiero chequear tu saldo antes de salir:
🔗 https://salta.miredbus.com.ar/

Si cargaste o usaste la tarjeta, ¡no te olvides de anotar tu saldo actualizado!
Usá: \`/setsaldo MONTO\`

Podés consultar tus montos guardados con \`/misaldo\`.
`;
  await bot.sendMessage(chatId, msg, { parse_mode: 'Markdown' });
}

export async function handleSaldoHelpCommand(bot: TelegramBot, chatId: string) {
  const helpText = config.enableSaldoAutomatico ? `
💳 *Ayuda de Consulta de Saldo*

Para ver el saldo de tu tarjeta SAETA tenés que resolver un captcha por seguridad.

*Pasos:*
1. Enviá \`/saldo NUMERO_DE_TARJETA\`
2. Te voy a responder con una imagen.
3. Leela y respondé \`/captcha CODIGO\`

*Comandos útiles:*
- \`/guardarTarjeta NUMERO [alias]\`: Para no escribir el número cada vez.
- \`/misTarjetas\`: Lista tus tarjetas.
- \`/borrarTarjeta NUMERO\`: Borra una tarjeta guardada.
- \`/cancelarsaldo\`: Cancela un pedido de captcha en curso.
  ` : `
💳 *Ayuda de Saldo Manual*

La consulta automática está desactivada, pero te ayudo a llevar el control:

1. \`/guardarTarjeta NUMERO [alias]\`: Registra tu tarjeta.
2. \`/setsaldo MONTO\`: Registra tu último saldo conocido.
3. \`/misaldo\`: Te muestra tus saldos y te avisa si están desactualizados.
4. \`/saldorecordatorio\`: Tips para no olvidarte de cargar.
  `;
  await bot.sendMessage(chatId, helpText, { parse_mode: 'Markdown' });
}
