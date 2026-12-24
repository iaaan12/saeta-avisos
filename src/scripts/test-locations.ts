import './require-safe-test-database.js';
import assert from 'node:assert/strict';
import * as storage from '../storage/index.js';
import { applySharedLocation } from '../services/locationAssignmentService.js';

const CHAT_ID = 'location-service-test';
const locations = [
  { lat: -24.7890, lng: -65.4103 },
  { lat: -24.7865, lng: -65.3995 },
  { lat: -24.8015, lng: -65.4055 },
  { lat: -24.7290, lng: -65.4100 },
  { lat: -24.7790, lng: -65.4020 }
];

async function main() {
  await storage.getOrCreateUserConfig(CHAT_ID);
  await storage.updateUserConfig(CHAT_ID, {
    selectedLineCodesJson: JSON.stringify(['500', '803']),
    selectedStopsJson: '{}',
    temporaryStopsJson: '{}'
  });
  let successfulAssignments = 0;
  for (const location of locations) {
    const result = await applySharedLocation(CHAT_ID, location.lat, location.lng);
    assert.equal(result.success, true);
    assert.ok(((result.assignedPermanent?.length ?? 0) + (result.assignedTemporary?.length ?? 0)) > 0);
    successfulAssignments++;
  }
  const state = await storage.getOrCreateUserConfig(CHAT_ID);
  const temporaryStops = JSON.parse(state.temporaryStopsJson) as Record<string, string>;
  assert.ok(state.currentLocationUpdatedAt);
  assert.ok(Object.keys(temporaryStops).length > 0);
  console.log(JSON.stringify({ ok: true, locations: successfulAssignments }));
}

main()
  .catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  })
  .finally(async () => {
    await storage.prisma.userConfig.deleteMany({ where: { telegramChatId: CHAT_ID } }).catch(() => undefined);
    await storage.prisma.$disconnect();
  });
