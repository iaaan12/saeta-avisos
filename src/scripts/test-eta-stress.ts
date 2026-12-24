import './require-safe-test-database.js';
import assert from 'node:assert/strict';
import { getAllLineas, getOrCreateUserConfig, getParadasLinea, prisma, updateUserConfig } from '../storage/index.js';
import { getUserETAs } from '../bot/eta-service.js';

function isNearTargetTime(targetTimeStr: string, lookaheadMins: number, currentTimeMinutes: number): boolean {
  const [h, m] = targetTimeStr.split(':').map(Number);
  const targetMins = h * 60 + m;
  let diff = targetMins - currentTimeMinutes;
  if (diff < -720) diff += 1440;
  if (diff > 720) diff -= 1440;
  return diff >= -5 && diff <= lookaheadMins;
}

const CHAT_ID = 'eta-stress-user';

async function main() {
  const lines = await getAllLineas();
  const fixtures: Array<{ codLinea: string; codParada: string }> = [];
  for (const line of lines) {
    const stops = await getParadasLinea(line.codLinea);
    if (stops.length > 0) fixtures.push({ codLinea: line.codLinea, codParada: stops[0].codigoParada });
    if (fixtures.length === 30) break;
  }
  assert.equal(fixtures.length, 30, 'Se requieren 30 líneas con paradas para el estrés ETA.');
  await getOrCreateUserConfig(CHAT_ID);

  for (const fixture of fixtures) {
    await updateUserConfig(CHAT_ID, {
      selectedLineCodesJson: JSON.stringify([fixture.codLinea]),
      selectedStopsJson: JSON.stringify({ [fixture.codLinea]: fixture.codParada }),
      targetTime: null
    });
    const result = await getUserETAs(CHAT_ID);
    assert.ok(String(result).trim().length > 0, `ETA vacío para la línea ${fixture.codLinea}.`);
  }

  const timeTests = [
    ['07:30', 7 * 60 + 10, true],
    ['07:30', 6 * 60 + 50, false],
    ['07:30', 7 * 60 + 35, true],
    ['07:30', 7 * 60 + 40, false],
    ['00:10', 23 * 60 + 50, true],
    ['00:10', 15, true]
  ] as const;
  for (const [target, current, expected] of timeTests) {
    assert.equal(isNearTargetTime(target, 30, current), expected);
  }
  console.log(JSON.stringify({ ok: true, etaQueries: fixtures.length, timeAssertions: timeTests.length }));
}

main()
  .catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.userConfig.deleteMany({ where: { telegramChatId: CHAT_ID } }).catch(() => undefined);
    await prisma.$disconnect();
  });
