import prisma from './prisma.js';

export async function logSaldoQuery(data: {
  telegramChatId: string;
  numeroMasked: string;
  success: boolean;
  estadoTarjeta?: string;
  tipoTarjeta?: string;
  fechaSaldo?: string;
  errorMessage?: string;
}) {
  return await prisma.saldoQueryLog.create({
    data: {
      telegramChatId: data.telegramChatId,
      numeroMasked: data.numeroMasked,
      success: data.success,
      estadoTarjeta: data.estadoTarjeta,
      tipoTarjeta: data.tipoTarjeta,
      fechaSaldo: data.fechaSaldo,
      errorMessage: data.errorMessage
    }
  });
}
