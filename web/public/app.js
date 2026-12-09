const $ = (id) => document.getElementById(id);
const estado = { nodos: [], controlable: false, inventarios: {}, historial: [] };

function escapar(texto) {
  return String(texto).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function nuevaClave() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function pedirJson(metodo, url, cuerpo, headers = {}) {
  try {
    const r = await fetch(url, {
      method: metodo,
      headers: { 'content-type': 'application/json', ...headers },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      signal: AbortSignal.timeout(8000),
    });
    const texto = await r.text();
    return { status: r.status, datos: texto ? JSON.parse(texto) : {} };
  } catch {
    return { status: 0, datos: { error: 'no se pudo conectar con el servidor' } };
  }
}

function llenarSelect(select, opciones) {
  const actual = select.value;
  select.innerHTML = opciones.map(([valor, texto]) => `<option value="${escapar(valor)}">${escapar(texto)}</option>`).join('');
  if (opciones.some(([valor]) => valor === actual)) select.value = actual;
}

function pintarNodos() {
  $('nodos').innerHTML = estado.nodos.map((n) => {
    const inv = estado.inventarios[n.id];
    const producto = n.productos[0];
    const stock = inv && inv.productos ? inv.productos[producto] : null;
    const boton = estado.controlable
      ? `<button class="${n.salud === 'ok' ? 'peligro' : ''}" data-nodo="${n.id}" data-accion="${n.salud === 'ok' ? 'apagar' : 'encender'}">${n.salud === 'ok' ? 'Apagar nodo' : 'Encender nodo'}</button>`
      : '';
    return `<div class="nodo ${n.salud === 'ok' ? '' : 'caido'}">
      <header><strong>${escapar(n.id)} · ${escapar(n.nombre)}</strong><span class="pill ${n.salud}">${n.salud}</span></header>
      <div class="dato">Dueño de: ${escapar(n.productos.join(', '))}</div>
      <div class="stock">${stock === null || stock === undefined ? '—' : stock}</div>
      <div class="dato">${inv ? `${inv.despachados} despachados · ${inv.rechazados} rechazados` : 'sin datos'}</div>
      ${boton}
    </div>`;
  }).join('');
  $('notaControl').textContent = estado.controlable
    ? 'Apaga un nodo y pide su producto entrando por otro: verás cómo falla el reenvío y cómo el cliente reintenta con la misma clave.'
    : 'Cada nodo corre en un servidor distinto.';
}

function pintarHistorial() {
  if (estado.historial.length === 0) {
    $('historial').innerHTML = '<p class="vacio">Todavía no hay pedidos.</p>';
    return;
  }
  const filas = estado.historial.map((h) => `<tr>
    <td>${escapar(h.hora)}</td>
    <td>${escapar(h.id || '—')}</td>
    <td>${escapar(h.cliente)}</td>
    <td>${h.cantidad} × ${escapar(h.producto)}</td>
    <td class="estado ${h.estado}">${escapar(h.estado)}</td>
    <td>${escapar(h.ruta)}</td>
  </tr>`).join('');
  $('historial').innerHTML = `<table><thead><tr><th>Hora</th><th>Pedido</th><th>Cliente</th><th>Producto</th><th>Estado</th><th>Recorrido</th></tr></thead><tbody>${filas}</tbody></table>`;
}

async function actualizar() {
  const r = await pedirJson('GET', '/api/nodos');
  if (r.status !== 200) return;
  estado.nodos = r.datos.nodos;
  estado.controlable = r.datos.controlable;
  const inventarios = await Promise.all(estado.nodos.map((n) => n.salud === 'ok'
    ? pedirJson('GET', `/api/nodos/${n.id}/inventario`)
    : Promise.resolve(null)));
  estado.nodos.forEach((n, i) => {
    estado.inventarios[n.id] = inventarios[i] && inventarios[i].status === 200 ? inventarios[i].datos : null;
  });

  const opcionesNodos = estado.nodos.map((n) => [n.id, `${n.id} · ${n.nombre}`]);
  llenarSelect($('entrada'), opcionesNodos);
  llenarSelect($('entradaBuscar'), opcionesNodos);
  llenarSelect($('producto'), estado.nodos.flatMap((n) => n.productos.map((p) => [p, `${p} (en ${n.id})`])));
  pintarNodos();
}

async function hacerPedido(evento) {
  evento.preventDefault();
  const entrada = $('entrada').value;
  const producto = $('producto').value;
  const cantidad = Number($('cantidad').value);
  const cliente = $('cliente').value.trim() || 'anonimo';
  const clave = nuevaClave();
  const intentos = [];
  $('enviar').disabled = true;

  let r;
  for (let intento = 1; intento <= 3; intento++) {
    r = await pedirJson('POST', `/api/nodos/${entrada}/pedidos`, { producto, cantidad, cliente }, { 'idempotency-key': clave });
    if (![0, 502, 503, 504].includes(r.status)) break;
    intentos.push(`Intento ${intento}: ${r.status || 'sin respuesta'} ${r.datos.error}. Se reintenta con la misma clave.`);
    if (intento < 3) await new Promise((res) => setTimeout(res, 800));
  }
  $('enviar').disabled = false;

  const registro = { hora: new Date().toLocaleTimeString(), cliente, producto, cantidad };
  let mensaje;
  if (r.status === 201 || r.status === 409) {
    const p = r.datos.pedido;
    const ruta = r.datos.enrutadoPor === p.atendidoPor
      ? `atendido directamente por ${p.atendidoPor}`
      : `entró por ${r.datos.enrutadoPor} y lo atendió ${p.atendidoPor}`;
    Object.assign(registro, { id: p.id, estado: p.estado, ruta });
    mensaje = p.estado === 'DESPACHADO'
      ? `Pedido <strong>${escapar(p.id)}</strong> despachado: ${p.cantidad} × ${escapar(p.producto)}, quedan ${p.restante}. ${escapar(ruta)}.`
      : `Pedido <strong>${escapar(p.id)}</strong> rechazado por falta de stock: había ${p.restante} y pediste ${p.cantidad}. ${escapar(ruta)}.`;
  } else {
    Object.assign(registro, { estado: 'ERROR', ruta: `${r.status || 'sin respuesta'}: ${r.datos.error}` });
    mensaje = `No se pudo completar el pedido (${r.status || 'sin respuesta'}): ${escapar(r.datos.error)}.`;
  }
  $('resultado').innerHTML = mensaje + (intentos.length ? `<ul>${intentos.map((t) => `<li>${escapar(t)}</li>`).join('')}</ul>` : '');
  estado.historial.unshift(registro);
  pintarHistorial();
  actualizar();
}

async function buscarPedido(evento) {
  evento.preventDefault();
  const entrada = $('entradaBuscar').value;
  const id = $('idPedido').value.trim();
  const r = await pedirJson('GET', `/api/nodos/${entrada}/pedidos/${encodeURIComponent(id)}`);
  if (r.status === 200) {
    const p = r.datos.pedido;
    $('resultadoBuscar').innerHTML = `<strong>${escapar(p.id)}</strong>: <span class="estado ${p.estado}">${escapar(p.estado)}</span>, ${p.cantidad} × ${escapar(p.producto)} para ${escapar(p.cliente)}. Lo guarda ${escapar(p.atendidoPor)}; preguntaste a ${escapar(entrada)}.`;
  } else {
    $('resultadoBuscar').textContent = `${r.status || 'Sin respuesta'}: ${r.datos.error}`;
  }
}

$('nodos').addEventListener('click', async (evento) => {
  const boton = evento.target.closest('button[data-nodo]');
  if (!boton) return;
  boton.disabled = true;
  await pedirJson('POST', `/api/nodos/${boton.dataset.nodo}/${boton.dataset.accion}`);
  await actualizar();
});

$('formulario').addEventListener('submit', hacerPedido);
$('buscar').addEventListener('submit', buscarPedido);
pintarHistorial();
actualizar();
setInterval(actualizar, 2000);
