import prisma from './prisma.js';
import { loadConfig } from '../config/index.js';

export async function getOrCreateUserConfig(telegramChatId: string) {
  let config = await prisma.userConfig.findUnique({ where: { telegramChatId } });
  if (!config) {
    const defaults = loadConfig();
    config = await prisma.userConfig.create({
      data: {
        telegramChatId,
        walkingTimeMinutes: defaults.defaultWalkingTimeMinutes,
        safetyMarginMinutes: defaults.defaultSafetyMarginMinutes
      }
    });
  }
  return config;
}
export async function updateUserConfig(telegramChatId: string, data: any) { return prisma.userConfig.update({ where: { telegramChatId }, data }); }
export async function getAllActiveUserConfigs() {
  const authorized = await prisma.authorizedUser.findMany({
    where: { status: 'ACTIVE' },
    select: { telegramChatId: true }
  });
  return prisma.userConfig.findMany({
    where: {
      recurringAlertsEnabled: true,
      alertsPaused: false,
      telegramChatId: { in: authorized.map(user => user.telegramChatId) }
    }
  });
}
