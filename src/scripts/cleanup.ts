import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function cleanup() {
  const res = await prisma.userConfig.deleteMany({
    where: {
      telegramChatId: {
        contains: 'test'
      }
    }
  });
  console.log(`Deleted ${res.count} fake users`);
  await prisma.$disconnect();
}

cleanup().catch(console.error);
