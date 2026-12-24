import { NoWaitDecision, calculateNoWaitDecisions } from '../services/noWaitService.js';

const TEST_CHAT_ID = "TEST_NOWAIT_9999";

async function runTests() {
  console.log('--- Iniciando pruebas de Modo No Esperar ---\n');

  // Helper para correr caso
  function runCase(name: string, walk: number, margin: number, mockedInfo: any) {
    console.log(`\n=========================================`);
    console.log(`Prueba: ${name}`);

    const decisions = calculateNoWaitDecisions(TEST_CHAT_ID, mockedInfo, walk, margin);
    for (const d of decisions) {
      console.log(`-> Línea ${d.codLinea} | Estado: ${d.status}`);
      console.log(`   Mensaje: ${d.message}`);
      if (d.warning) console.log(`   ⚠️ Warning: ${d.warning}`);
    }
  }

  // Caso 1: wait_home
  runCase("ETA 15, caminata 5, margen 2 -> wait_home", 5, 2, [
    { codLinea: '5A', etaMinutes: 15, freshness: 'fresh', confidence: 'high' }
  ]);

  // Caso 2: leave_now
  runCase("ETA 7, caminata 5, margen 2 -> leave_now", 5, 2, [
    { codLinea: '5B', etaMinutes: 7, freshness: 'fresh', confidence: 'high' }
  ]);

  // Caso 3: leave_urgent
  runCase("ETA 4, caminata 5, margen 1 -> leave_urgent", 5, 1, [
    { codLinea: '5C', etaMinutes: 4, freshness: 'fresh', confidence: 'high' }
  ]);

  // Caso 4: too_late
  runCase("colectivo ya pasó -> too_late", 5, 2, [
    { codLinea: '8A', error: 'Los coches actuales ya pasaron o están inactivos.' }
  ]);

  // Caso 5: no_reliable_data
  runCase("dato viejo -> no_reliable_data", 5, 2, [
    { codLinea: '1A', etaMinutes: 10, freshness: 'very_stale', confidence: 'high' }
  ]);

  // Caso 6: missing_config
  runCase("sin parada -> missing_config", 5, 2, [
    { codLinea: '2B', error: 'Falta configurar la parada.' }
  ]);

  // Caso 7: Múltiples líneas (ordenamiento)
  runCase("Varias líneas configuradas -> ordenar por conveniencia", 5, 2, [
    { codLinea: 'L1-Wait', etaMinutes: 20, freshness: 'fresh' },
    { codLinea: 'L2-LeaveUrgent', etaMinutes: 6, freshness: 'fresh' }, // 6 - 5 - 2 = -1 -> leave_urgent
    { codLinea: 'L3-LeaveNow', etaMinutes: 8, freshness: 'fresh' },   // 8 - 5 - 2 = 1 -> leave_now
    { codLinea: 'L4-TooLate', error: 'ya pasaron' }
  ]);

  console.log('\n--- Pruebas finalizadas ---');
}

runTests().catch(console.error);
