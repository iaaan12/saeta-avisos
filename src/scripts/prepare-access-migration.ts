import prisma from '../storage/prisma.js';
import { loadConfig } from '../config/index.js';
import { deleteAllUserData, ensureOwner } from '../security/access-service.js';

const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

export async function prepareAccessMigration(options: { apply: boolean; now?: Date }) {
  const ownerChatId = loadConfig().telegramOwnerChatId;
  if (!ownerChatId) throw new Error('Falta TELEGRAM_OWNER_CHAT_ID.');
  const now = options.now ?? new Date();
  const [configs, authorized] = await Promise.all([
    prisma.userConfig.findMany({ select: { telegramChatId: true } }),
    prisma.authorizedUser.findMany({ select: { telegramChatId: true } })
  ]);
  const authorizedIds = new Set(authorized.map(user => user.telegramChatId));
  const testIds = configs
    .map(config => config.telegramChatId)
    .filter(chatId => chatId !== ownerChatId && !/^-?\d+$/.test(chatId));
  const usersToSeed = configs
    .map(config => config.telegramChatId)
    .filter(chatId => chatId !== ownerChatId && /^-?\d+$/.test(chatId) && !authorizedIds.has(chatId));

  if (options.apply) {
    await ensureOwner();
    for (const testId of testIds) await deleteAllUserData(ownerChatId, testId);
    if (usersToSeed.length > 0) {
      await prisma.authorizedUser.createMany({
        data: usersToSeed.map(telegramChatId => ({
          telegramChatId,
          status: 'PENDING' as const,
          requestedAt: now,
          deleteAfter: new Date(now.getTime() + RETENTION_MS)
        })),
        skipDuplicates: true
      });
    }
  }

  return {
    apply: options.apply,
    testIdentitiesToDelete: testIds.length,
    existingUsersToProtectAsPending: usersToSeed.length
  };
}

async function main() {
  const result = await prepareAccessMigration({ apply: process.argv.includes('--apply') });
  console.log(JSON.stringify(result));
}

if (require.main === module) {
  main()
    .catch(error => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    })
    .finally(async () => prisma.$disconnect());
}
