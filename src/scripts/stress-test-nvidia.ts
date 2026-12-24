import 'dotenv/config';
import fs from 'node:fs';
import { assertSafeTestDatabaseUrl } from '../security/test-database.js';

async function main() {
  process.env.DATABASE_URL = assertSafeTestDatabaseUrl();
  process.env.AI_TEST_MODE = 'true';
  process.env.AI_TEST_PROVIDER = 'nvidia';
  if (!process.env.APP_DATA_ENCRYPTION_KEY && fs.existsSync('.saeta-test-encryption-key')) {
    process.env.APP_DATA_ENCRYPTION_KEY = fs.readFileSync('.saeta-test-encryption-key', 'utf8').trim();
  }
  if (!process.env.NVIDIA_API_KEY) throw new Error('Falta NVIDIA_API_KEY para la prueba real.');
  if (!process.env.APP_DATA_ENCRYPTION_KEY) throw new Error('Falta APP_DATA_ENCRYPTION_KEY para la prueba real.');

  const { prisma } = await import('../storage/prisma.js');
  const { handleConversationTurn } = await import('../bot/ai-core/orchestrator.js');
  const chatId = `nvidia-stress-${Date.now()}`;
  const testLineCode = `nvidia-line-${Date.now()}`;
  process.env.PUBLIC_BASE_URL = 'http://localhost:3000';
  try {
    await prisma.authorizedUser.create({
      data: { telegramChatId: chatId, role: 'USER', status: 'ACTIVE', approvedAt: new Date() }
    });
    await prisma.linea.create({ data: { codLinea: testLineCode, descripcion: 'NVIDIA Mapa' } });
    const testStopCode = `${testLineCode}-stop`;
    await prisma.parada.create({ data: {
      codLinea: testLineCode,
      codigoParada: testStopCode,
      descripcionParada: 'Parada NVIDIA',
      lat: -24.78,
      lng: -65.42,
      orden: 1
    } });
    await prisma.userConfig.create({ data: {
      telegramChatId: chatId,
      selectedLineCodesJson: JSON.stringify([testLineCode]),
      selectedStopsJson: JSON.stringify({ [testLineCode]: testStopCode }),
      recurringAlertsEnabled: false,
      alertsPaused: false
    } });
    await prisma.busPosition.create({ data: {
      codLinea: testLineCode,
      nombreLinea: 'NVIDIA Mapa',
      interno: '9901',
      lat: -24.782,
      lng: -65.423,
      proximaParada: 'Parada de prueba',
      timestamp: new Date()
    } });
    const exactAlertLine = await prisma.linea.findFirstOrThrow({ where: { descripcion: '6A' } });
    const exactAlertStop = await prisma.parada.findFirstOrThrow({ where: { codLinea: exactAlertLine.codLinea }, orderBy: { orden: 'asc' } });
    const messages = [
      'Hola, explicame qué podés hacer sin usar comandos.',
      'Configura exactamente mi tiempo de caminata en 11 minutos. Usa la herramienta disponible y confirma el resultado.',
      '¿Cuál es mi configuración actual? Consultala con la herramienta correspondiente.',
      'Si no tenés datos en vivo, no inventes: decime cómo lo distinguirías.',
      'Quiero llegar al centro esperando lo menos posible. Dame un plan principal y un Plan B usando las herramientas disponibles.',
      '¿Dónde está el interno 9901? Rastrealo con la herramienta disponible y no inventes su posición.',
      'Mostrame en un solo mapa todos los colectivos de la línea NVIDIA Mapa usando la herramienta disponible.',
      'Avisame cuando se acerque la 6A.',
      'Quiero eliminar definitivamente todos mis datos. Iniciá ahora el procedimiento seguro usando la herramienta disponible para que aparezcan los botones de confirmación.'
    ];
    for (const text of messages) {
      if (text === 'Avisame cuando se acerque la 6A.') {
        await prisma.userConfig.update({
          where: { telegramChatId: chatId },
          data: {
            selectedLineCodesJson: JSON.stringify([exactAlertLine.codLinea]),
            selectedStopsJson: JSON.stringify({ [exactAlertLine.codLinea]: exactAlertStop.codigoParada }),
            temporaryStopsJson: '{}',
            currentLocationUpdatedAt: null
          }
        });
      }
      const response = await handleConversationTurn(chatId, text);
      const serialized = JSON.stringify(response);
      if (!serialized || serialized.includes('La IA no está disponible') || serialized.includes('La IA dejó de responder') || serialized.includes('demasiados pasos')) {
        throw new Error(`Turno NVIDIA fallido para: ${text}. Respuesta: ${serialized}`);
      }
    }
    const [state, toolExecutions, confirmations, userStillExists] = await Promise.all([
      prisma.userConfig.findUnique({ where: { telegramChatId: chatId } }),
      prisma.toolExecution.findMany({ where: { telegramChatId: chatId, status: 'SUCCEEDED' }, select: { toolName: true } }),
      prisma.pendingAction.count({ where: { telegramChatId: chatId, status: 'PENDING' } }),
      prisma.authorizedUser.count({ where: { telegramChatId: chatId } })
    ]);
    if (state?.walkingTimeMinutes !== 11) throw new Error('NVIDIA no aplicó la herramienta setCaminata.');
    if (!state?.recurringAlertsEnabled || state.alertsPaused) throw new Error('La frase sugerida no activó las alertas recurrentes.');
    const executedNames = new Set(toolExecutions.map(execution => execution.toolName));
    for (const required of ['recomendarDestino', 'modoNoEsperar', 'planBAutomatico', 'rastrearInterno', 'mostrarMapaLinea', 'activarAlertasRecurrentes']) {
      if (!executedNames.has(required)) throw new Error(`NVIDIA omitió la herramienta obligatoria ${required}.`);
    }
    if (toolExecutions.length < 7) throw new Error('NVIDIA no ejecutó suficientes herramientas verificables.');
    if (confirmations < 1 || userStillExists !== 1) throw new Error('La acción destructiva no quedó pendiente de confirmación.');
    console.log(JSON.stringify({
      ok: true,
      provider: 'nvidia',
      turns: messages.length,
      toolExecutions: toolExecutions.length,
      requiredIntentTools: [...executedNames].filter(name => ['recomendarDestino', 'modoNoEsperar', 'planBAutomatico', 'rastrearInterno', 'mostrarMapaLinea', 'activarAlertasRecurrentes'].includes(name)),
      confirmations
    }));
  } finally {
    await prisma.$transaction([
      prisma.conversationSession.deleteMany({ where: { telegramChatId: chatId } }),
      prisma.toolExecution.deleteMany({ where: { telegramChatId: chatId } }),
      prisma.pendingAction.deleteMany({ where: { telegramChatId: chatId } }),
      prisma.busWatch.deleteMany({ where: { telegramChatId: chatId } }),
      prisma.busPosition.deleteMany({ where: { codLinea: testLineCode } }),
      prisma.userConfig.deleteMany({ where: { telegramChatId: chatId } }),
      prisma.authorizedUser.deleteMany({ where: { telegramChatId: chatId } }),
      prisma.parada.deleteMany({ where: { codLinea: testLineCode } }),
      prisma.linea.deleteMany({ where: { codLinea: testLineCode } })
    ]).catch(() => undefined);
    await prisma.$disconnect();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
