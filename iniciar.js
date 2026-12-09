const { spawn } = require('child_process');
const path = require('path');

const PUERTOS_INTERNOS = { N1: 17001, N2: 17002, N3: 17003 };
for (const [id, puerto] of Object.entries(PUERTOS_INTERNOS)) process.env[`${id}_URL`] = `http://127.0.0.1:${puerto}`;

const { NODES } = require('./rest/config');
const { crearWeb } = require('./web/servidor');

const PUERTO = Number(process.env.PORT || 8080);
const hijos = new Map();
const apagados = new Set();
let deteniendo = false;

function lanzar(id) {
  const hijo = spawn(process.execPath, [path.join(__dirname, 'rest', 'nodo.js'), id], {
    env: { ...process.env, PORT: String(PUERTOS_INTERNOS[id]), HOST: '127.0.0.1' },
    stdio: 'inherit',
  });
  hijo.on('exit', (codigo) => {
    hijos.delete(id);
    if (deteniendo || apagados.has(id)) return;
    console.log(`[iniciar] el nodo ${id} termino (codigo ${codigo}), se reinicia en 1 s`);
    setTimeout(() => { if (!apagados.has(id) && !hijos.has(id)) lanzar(id); }, 1000);
  });
  hijos.set(id, hijo);
}

const control = {
  async apagar(id) {
    apagados.add(id);
    const hijo = hijos.get(id);
    if (hijo) hijo.kill();
  },
  async encender(id) {
    apagados.delete(id);
    if (!hijos.has(id)) lanzar(id);
    await new Promise(r => setTimeout(r, 400));
  },
};

for (const nodo of NODES) lanzar(nodo.id);
crearWeb({ puerto: PUERTO, control });

function detener() {
  deteniendo = true;
  for (const hijo of hijos.values()) hijo.kill();
  process.exit(0);
}

process.on('SIGINT', detener);
process.on('SIGTERM', detener);
