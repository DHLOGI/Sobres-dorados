// Pasarela de pagos. "wompi" (tarjeta y PSE en Colombia) o "sim" para pruebas locales.
// Para otra pasarela: implementar checkout() y un webhook que termine en applyTransaction().
import { createHash, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';
import { one, run, tx, log } from './db.js';
import { deliver } from './packs.js';
import { fail } from './http.js';

const sha = (s) => createHash('sha256').update(s).digest('hex');

export function checkout(order) {
  if (config.paymentProvider === 'sim') return { url: `#/pago-simulado/${order.reference}` };
  const amount = String(order.price_cop * 100);
  const url = new URL(config.wompi.checkoutUrl);
  url.search = new URLSearchParams({
    'public-key': config.wompi.publicKey,
    currency: 'COP',
    'amount-in-cents': amount,
    reference: order.reference,
    'signature:integrity': sha(order.reference + amount + 'COP' + config.wompi.integritySecret),
    'redirect-url': `${config.publicUrl}/?pedido=${order.reference}`,
    'customer-data:email': order.user_email,
  }).toString();
  return { url: url.toString() };
}

export function validWompiEvent(body) {
  const props = body?.signature?.properties;
  const given = String(body?.signature?.checksum || '').toLowerCase();
  if (!Array.isArray(props) || !/^[0-9a-f]{64}$/.test(given)) return false;
  const values = props.map((p) => String(p).split('.').reduce((o, k) => o?.[k], body.data)).join('');
  const expected = sha(`${values}${body.timestamp}${config.wompi.eventsSecret}`);
  // Los campos que usamos deben estar cubiertos por la firma.
  const covers = ['transaction.id', 'transaction.status', 'transaction.amount_in_cents'].every((p) => props.includes(p));
  return covers && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

/** Aplica el estado de una transacción verificada al pedido correspondiente. */
export function applyTransaction(t) {
  return tx(() => {
    const order = one('SELECT * FROM orders WHERE reference=?', t.reference);
    if (!order || order.source !== 'compra') return null;
    if (t.status === 'APPROVED') {
      if (t.currency !== 'COP' || t.amount_in_cents !== order.price_cop * 100) {
        log('pago_monto_no_coincide', order.user_id, { referencia: order.reference, recibido: t.amount_in_cents, moneda: t.currency });
        run("UPDATE orders SET status='revisar' WHERE id=? AND status!='pagado'", order.id);
        return order;
      }
      return deliver(order.id, t.id);
    }
    if (['DECLINED', 'VOIDED', 'ERROR'].includes(t.status)) {
      if (order.status === 'pendiente') run("UPDATE orders SET status='rechazado', provider_tx_id=? WHERE id=?", t.id, order.id);
      else if (order.status === 'pagado' && order.provider_tx_id === t.id) {
        log('pago_anulado_tras_entrega', order.user_id, { referencia: order.reference, estado: t.status });
      }
    }
    return order;
  });
}

/** Respaldo del webhook: al volver del checkout se consulta la transacción a Wompi. */
export async function confirmWithWompi(txId, reference) {
  if (config.paymentProvider !== 'wompi') return;
  if (!/^[\w-]{5,80}$/.test(txId)) fail(400, 'Transacción inválida.');
  const res = await fetch(`${config.wompi.apiUrl}/transactions/${txId}`);
  if (!res.ok) return;
  const t = (await res.json()).data;
  if (t?.reference === reference) applyTransaction(t);
}
