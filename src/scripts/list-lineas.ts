import { getAllLineas } from '../storage/index.js';
async function run() { const l = await getAllLineas(); console.log(l.map(x => `${x.codLinea}: ${x.descripcion}`).join('\n')); }
run();
