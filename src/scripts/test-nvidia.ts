import { loadConfig } from '../config/index.js';
import { NvidiaProvider } from '../bot/ai-core/providers.js';

async function main() {
  process.env.AI_TEST_MODE = 'true';
  const config = loadConfig();
  if (!config.nvidiaApiKey) throw new Error('Falta NVIDIA_API_KEY para la prueba real.');

  const provider = new NvidiaProvider(config.nvidiaApiKey, config.nvidiaModel, config.aiTimeoutMs);
  const output = await provider.generateTurn({
    systemInstruction: 'Sos un asistente de prueba. Respondé en español y no inventes datos en vivo.',
    messages: [{ role: 'user', text: 'Explicá en una frase qué diferencia hay entre un dato en vivo y una estimación.' }],
    tools: []
  });
  if (!output.text.trim()) throw new Error('NVIDIA devolvió una respuesta vacía.');
  console.log(JSON.stringify({ ok: true, provider: output.provider, textLength: output.text.length }));
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
