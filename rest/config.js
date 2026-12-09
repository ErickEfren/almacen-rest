const NODES = [
  { id: 'N1', name: 'Almacen Norte', port: 7001, products: { Manzanas: 10 } },
  { id: 'N2', name: 'Almacen Centro', port: 7002, products: { Peras: 8 } },
  { id: 'N3', name: 'Almacen Sur', port: 7003, products: { Bananas: 12 } },
].map(n => ({ ...n, url: (process.env[`${n.id}_URL`] || `http://127.0.0.1:${n.port}`).replace(/\/+$/, '') }));

const HOST = process.env.HOST || '0.0.0.0';

module.exports = { NODES, HOST };
