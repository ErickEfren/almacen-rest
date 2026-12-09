const http = require('http');
const fs = require('fs');
const path = require('path');
const { NODES, HOST } = require('../rest/config');

const PUBLICO = path.join(__dirname, 'public');
const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

function enviarJson(res, status, cuerpo) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(cuerpo));
}

function leerCuerpo(req) {
  return new Promise((resolve) => {
    let datos = '';
    req.on('data', (fragmento) => {
      if (datos.length <= 100000) datos += fragmento;
    });
    req.on('end', () => resolve(datos));
  });
}

function servirArchivo(res, nombre) {
  const ruta = path.join(PUBLICO, nombre);
  if (!ruta.startsWith(PUBLICO) || !fs.existsSync(ruta) || fs.statSync(ruta).isDirectory()) {
    enviarJson(res, 404, { error: 'archivo no encontrado' });
    return;
  }
  res.writeHead(200, { 'content-type': TIPOS[path.extname(ruta)] || 'application/octet-stream' });
  fs.createReadStream(ruta).pipe(res);
}

async function reenviar(req, res, nodo, ruta) {
  const cuerpo = req.method === 'POST' ? await leerCuerpo(req) : undefined;
  const headers = { 'content-type': 'application/json' };
  if (req.headers['idempotency-key']) headers['idempotency-key'] = req.headers['idempotency-key'];
  try {
    const r = await fetch(`${nodo.url}${ruta}`, {
      method: req.method,
      headers,
      body: cuerpo,
      signal: AbortSignal.timeout(5000),
    });
    res.writeHead(r.status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(await r.text());
  } catch (err) {
    const tiempo = err.name === 'TimeoutError';
    enviarJson(res, tiempo ? 504 : 502, { error: `el nodo ${nodo.id} ${tiempo ? 'no respondio a tiempo' : 'no esta disponible'}` });
  }
}

async function listarNodos(control) {
  const nodos = await Promise.all(NODES.map(async (n) => {
    let salud = 'caido';
    try {
      const r = await fetch(`${n.url}/salud`, { signal: AbortSignal.timeout(1000) });
      salud = r.ok ? 'ok' : 'error';
    } catch {}
    return { id: n.id, nombre: n.name, productos: Object.keys(n.products), salud };
  }));
  return { nodos, controlable: Boolean(control) };
}

function crearWeb({ puerto, control = null }) {
  const servidor = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const ruta = url.pathname.replace(/(.)\/+$/, '$1');
    try {
      if (req.method === 'GET' && ruta === '/salud') return enviarJson(res, 200, { estado: 'ok', servicio: 'web' });
      if (req.method === 'GET' && ruta === '/api/nodos') return enviarJson(res, 200, await listarNodos(control));

      const m = ruta.match(/^\/api\/nodos\/(N\d+)(\/.*)?$/);
      if (m) {
        const nodo = NODES.find(n => n.id === m[1]);
        if (!nodo) return enviarJson(res, 404, { error: `nodo desconocido: ${m[1]}` });
        const resto = m[2] || '/';

        if (req.method === 'POST' && (resto === '/apagar' || resto === '/encender')) {
          if (!control) return enviarJson(res, 403, { error: 'los nodos corren en otros servidores y no se pueden apagar desde aqui' });
          if (resto === '/apagar') await control.apagar(nodo.id);
          else await control.encender(nodo.id);
          return enviarJson(res, 200, { nodo: nodo.id, accion: resto.slice(1) });
        }

        const permitida = (req.method === 'GET' && /^\/(stock|inventario|salud|pedidos\/[^/]+)$/.test(resto))
          || (req.method === 'POST' && resto === '/pedidos');
        if (!permitida) return enviarJson(res, 404, { error: 'ruta no encontrada' });
        return reenviar(req, res, nodo, resto);
      }

      if (req.method !== 'GET') return enviarJson(res, 405, { error: 'metodo no permitido' });
      return servirArchivo(res, ruta === '/' ? 'index.html' : ruta.slice(1));
    } catch (err) {
      console.error('[web]', err);
      enviarJson(res, 500, { error: 'error interno del servidor web' });
    }
  });
  servidor.listen(puerto, HOST, () => console.log(`[web] escuchando en http://${HOST}:${puerto}`));
  return servidor;
}

if (require.main === module) {
  crearWeb({ puerto: Number(process.env.PORT || 8080) });
}

module.exports = { crearWeb };
