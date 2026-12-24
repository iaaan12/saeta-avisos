import prisma from '../storage/prisma.js';
import {
  decryptSensitive,
  encryptSensitive,
  getLastDigits,
  isEncryptedValue,
  sensitiveLookupHash
} from '../security/crypto.js';

export async function migrateSensitiveData(options: { apply: boolean }) {
  const checkOnly = !options.apply;
  const cards = await prisma.saetaCard.findMany();
  const pendingQueries = await prisma.pendingSaldoQuery.findMany();
  let cardsToMigrate = 0;
  let cookiesToMigrate = 0;
  let pendingCardNumbersToMigrate = 0;

  for (const card of cards) {
    const plain = decryptSensitive(card.numeroTarjeta);
    const needsMigration = !isEncryptedValue(card.numeroTarjeta) || !card.numeroLookupHash || !card.numeroLast4;
    if (!needsMigration) continue;
    cardsToMigrate++;
    if (!checkOnly) {
      await prisma.saetaCard.update({
        where: { id: card.id },
        data: {
          numeroTarjeta: encryptSensitive(plain),
          numeroLookupHash: sensitiveLookupHash(plain),
          numeroLast4: getLastDigits(plain)
        }
      });
    }
  }

  for (const query of pendingQueries) {
    const sessionCookie = decryptSensitive(query.sessionCookie);
    const numeroTarjeta = decryptSensitive(query.numeroTarjeta);
    const cookieNeedsMigration = !isEncryptedValue(query.sessionCookie);
    const cardNeedsMigration = !isEncryptedValue(query.numeroTarjeta);
    if (cookieNeedsMigration) cookiesToMigrate++;
    if (cardNeedsMigration) pendingCardNumbersToMigrate++;
    if (!checkOnly) {
      await prisma.pendingSaldoQuery.update({
        where: { id: query.id },
        data: {
          sessionCookie: cookieNeedsMigration ? encryptSensitive(sessionCookie) : query.sessionCookie,
          numeroTarjeta: cardNeedsMigration ? encryptSensitive(numeroTarjeta) : query.numeroTarjeta
        }
      });
    }
  }

  return { checkOnly, cardsToMigrate, cookiesToMigrate, pendingCardNumbersToMigrate };
}

async function main() {
  const result = await migrateSensitiveData({ apply: process.argv.includes('--apply') });
  console.log(JSON.stringify(result));
  if (result.checkOnly && (result.cardsToMigrate > 0 || result.cookiesToMigrate > 0 || result.pendingCardNumbersToMigrate > 0)) {
    process.exitCode = 2;
  }
}

if (require.main === module) {
  main()
    .catch(error => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    })
    .finally(async () => prisma.$disconnect());
}
