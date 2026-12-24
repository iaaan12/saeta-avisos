import './require-safe-test-database.js';
import { spawn } from 'child_process';

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(message);
}

async function wait(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function runTests() {
  console.log('--- Iniciando prueba de humo de producción ---');

  const port = String(3100 + Math.floor(Math.random() * 500));
  const child = spawn(process.execPath, ['dist/main.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: port,
      TELEGRAM_BOT_TOKEN: '',
      TELEGRAM_TEST_BOT_TOKEN: '',
      USE_TELEGRAM_TEST_BOT: 'false',
      AUTO_SYNC_CATALOG_ON_STARTUP: 'false'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk.toString(); });
  child.stderr.on('data', chunk => { stderr += chunk.toString(); });

  try {
    let health: any = null;
    let liveStatus = 0;
    for (let attempt = 0; attempt < 20; attempt++) {
      try {
        liveStatus = (await fetch(`http://127.0.0.1:${port}/live`)).status;
        const response = await fetch(`http://127.0.0.1:${port}/health`);
        const responseText = await response.text();
        health = JSON.parse(responseText);
        if (liveStatus === 200) break;
      } catch {
        // process may still be starting
      }
      await wait(500);
    }

    assert(health, 'El proceso compilado no respondió /health.');
    assert(liveStatus === 200, '/live debe responder aunque la configuración sea inválida.');
    assert(health.ok === false, 'Sin token, el servicio no debe declararse saludable.');
    assert(typeof health.startupError === 'string', 'El healthcheck debe explicar el fallo de arranque sin revelar secretos.');
    assert((await fetch(`http://127.0.0.1:${port}/ready`)).status === 503, '/ready debe fallar cerrado sin token.');
    assert((await fetch(`http://127.0.0.1:${port}/inexistente`)).status === 404, 'Las rutas desconocidas deben devolver 404.');
    await wait(500);
    const processOutput = `${stdout}\n${stderr}`;
    assert(processOutput.includes('Servicio no listo'), 'Sin token, main debe registrar estado no listo.');
    console.log('OK - dist/main.js expone liveness y falla readiness sin token');
  } finally {
    child.kill('SIGTERM');
    await wait(500);
    if (!child.killed) child.kill('SIGKILL');
  }

  if (stderr.trim()) {
    console.log(`stderr observado:\n${stderr.trim()}`);
  }

  console.log('--- Prueba de humo de producción finalizada ---');
}

runTests().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
