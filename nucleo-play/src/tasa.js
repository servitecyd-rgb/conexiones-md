// Tasa USDT → Bs desde Binance P2P, con respaldo manual.
import { Capacitor, CapacitorHttp } from '@capacitor/core';

const URL_P2P = 'https://p2p.binance.com/bapi/c2c/v2/friendly/c2c/adv/search';
const CLAVE_CACHE = 'np_tasa_binance';

/**
 * Pide los anuncios de venta de USDT por bolívares en Binance P2P y
 * devuelve el promedio de los 5 primeros precios (lo que cuesta comprar 1 USDT).
 */
export async function tasaBinance() {
  const cuerpo = {
    asset: 'USDT', fiat: 'VES', tradeType: 'BUY', page: 1, rows: 10,
    payTypes: [], publisherType: null, merchantCheck: false,
  };
  let datos;
  if (Capacitor.isNativePlatform()) {
    // Desde el celular se usa la conexión nativa (Binance no permite pedirlo desde una web).
    const r = await CapacitorHttp.post({
      url: URL_P2P,
      headers: { 'Content-Type': 'application/json' },
      data: cuerpo,
      connectTimeout: 10000,
      readTimeout: 10000,
    });
    if (r.status !== 200) throw new Error('Binance respondió ' + r.status);
    datos = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
  } else {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 10000);
    try {
      const r = await fetch(URL_P2P, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo), signal: ctrl.signal,
      });
      if (!r.ok) throw new Error('Binance respondió ' + r.status);
      datos = await r.json();
    } finally { clearTimeout(t); }
  }
  const precios = (datos?.data || [])
    .map((a) => Number(a?.adv?.price))
    .filter((p) => Number.isFinite(p) && p > 0)
    .slice(0, 5);
  if (!precios.length) throw new Error('Binance no devolvió precios');
  const promedio = precios.reduce((s, p) => s + p, 0) / precios.length;
  const tasa = Math.round(promedio * 100) / 100;
  localStorage.setItem(CLAVE_CACHE, JSON.stringify({ tasa, en: Date.now() }));
  return tasa;
}

/** Última tasa de Binance que se logró leer (por si ahora no hay conexión). */
export function tasaGuardada() {
  try {
    const c = JSON.parse(localStorage.getItem(CLAVE_CACHE) || 'null');
    if (c && c.tasa > 0) return c;
  } catch { /* nada */ }
  return null;
}
