// Reglas de negocio de los sobres: sorteo de cartas, Tiquete Dorado y entrega.
import { randomBytes, randomInt } from 'node:crypto';
import { all, one, run, setting, now, bogotaDay, log, tx, maskEmail } from './db.js';
import { issueCode } from './codes.js';
import { fail } from './http.js';

const chance = (percent) => randomInt(1_000_000) < Math.round(percent * 10_000);

export const poolFor = (packId) => all(`SELECT c.*, cp.weight FROM cards c
  JOIN card_packs cp ON cp.card_id=c.id WHERE cp.pack_id=? AND c.archived=0`, packId);

function weightedPick(pool) {
  const total = pool.reduce((s, c) => s + c.weight, 0);
  let r = (randomInt(1_000_000_000) / 1_000_000_000) * total;
  for (const card of pool) if ((r -= card.weight) < 0) return card;
  return pool[pool.length - 1];
}

/** Un sobre solo se vende si se puede cumplir lo que anuncia. */
export function availability(pack) {
  if (!pack.active) return 'Sobre desactivado';
  const pool = poolFor(pack.id);
  if (!pool.length) return 'Catálogo en preparación';
  if (pack.ticket_prob > 0 && !pool.some((c) => c.ticket_eligible)) return 'Faltan cartas aptas para Tiquete Dorado';
  return null;
}

export function createOrder(user, packId, { source = 'compra', provider }) {
  const pack = one('SELECT * FROM packs WHERE id=?', packId) || fail(404, 'Ese sobre no existe.');
  const reason = availability(pack);
  if (reason) fail(409, `No disponible: ${reason}.`);
  const reference = `SD-${Date.now()}-${randomBytes(6).toString('hex')}`;
  const { lastInsertRowid } = run(`INSERT INTO orders
    (reference,user_id,user_email,user_name,pack_id,pack_name,price_cop,card_count,ticket_prob,free_cap_cop,source,provider,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    reference, user.id, user.email, user.name, pack.id, pack.name, source === 'canje' ? 0 : pack.price_cop,
    pack.card_count, pack.ticket_prob, pack.free_cap_cop, source, provider, now());
  return one('SELECT * FROM orders WHERE id=?', Number(lastInsertRowid));
}

/**
 * Entrega un pedido aprobado. Debe llamarse DENTRO de una transacción.
 * Es idempotente: un webhook repetido no genera cartas dos veces.
 */
export function deliver(orderId, txId = null) {
  const order = one('SELECT * FROM orders WHERE id=?', orderId);
  if (!order || order.status === 'pagado') return order;
  const at = now();
  const flag = (reason) => {
    run("UPDATE orders SET status='revisar', provider_tx_id=?, paid_at=? WHERE id=?", txId, at, order.id);
    log('pago_requiere_revision', order.user_id, { referencia: order.reference, motivo: reason });
    return one('SELECT * FROM orders WHERE id=?', order.id);
  };
  if (!order.user_id) return flag('Pago aprobado de una cuenta eliminada: gestionar reembolso.');
  const pool = poolFor(order.pack_id);
  const eligible = pool.filter((c) => c.ticket_eligible);
  const rolls = order.source === 'compra' || setting('free_packs_roll_ticket') === '1';
  const wins = rolls && chance(order.ticket_prob);
  if (!pool.length || (wins && !eligible.length)) return flag('Catálogo insuficiente al entregar.');

  const cards = Array.from({ length: order.card_count }, () => weightedPick(pool));
  let winner = -1;
  if (wins) {
    const candidates = cards.map((c, i) => (c.ticket_eligible ? i : -1)).filter((i) => i >= 0);
    winner = candidates.length ? candidates[randomInt(candidates.length)] : randomInt(cards.length);
    if (!candidates.length) cards[winner] = weightedPick(eligible);
  }
  cards.forEach((card, i) => {
    const type = i !== winner ? 'ninguno'
      : chance(Number(setting('free_product_share'))) ? 'producto_gratis' : 'edicion_solicitud';
    run(`INSERT INTO owned_cards (codigo_serie,user_id,order_id,sobre_id,carta_id,carta_nombre,rareza,
         front_image,back_image,code_position,fecha_compra,tiquete_tipo,tope_cop) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      issueCode(), order.user_id, order.id, order.pack_id, card.id, card.name, card.rarity,
      card.front_image, card.back_image, card.code_position, at, type,
      type === 'producto_gratis' ? order.free_cap_cop : null);
  });
  run("UPDATE orders SET status='pagado', provider_tx_id=?, paid_at=? WHERE id=?", txId, at, order.id);
  if (order.source === 'compra') detectUnusual(order.user_id, at);
  log(order.source === 'compra' ? 'compra' : 'canje', order.user_id, {
    referencia: order.reference, sobre: order.pack_name, valor_cop: order.price_cop, cartas: order.card_count,
    correo: maskEmail(order.user_email),
  });
  return one('SELECT * FROM orders WHERE id=?', order.id);
}

/** Alerta cuando un usuario supera N cartas compradas el mismo día (hora Colombia). */
function detectUnusual(userId, at) {
  const day = bogotaDay(at);
  const total = all("SELECT card_count, paid_at FROM orders WHERE user_id=? AND status='pagado' AND source='compra'", userId)
    .filter((o) => bogotaDay(o.paid_at) === day)
    .reduce((s, o) => s + o.card_count, 0);
  if (total <= Number(setting('unusual_threshold'))) return;
  const isNew = !one('SELECT 1 FROM alerts WHERE user_id=? AND day=?', userId, day);
  run(`INSERT INTO alerts (user_id,day,card_total,updated_at) VALUES (?,?,?,?)
       ON CONFLICT(user_id,day) DO UPDATE SET card_total=excluded.card_total, resolved=0, updated_at=excluded.updated_at`,
    userId, day, total, at);
  if (isNew) log('actividad_inusual', userId, { dia: day, cartas: total });
}

export const deliverInTx = (orderId, txId) => tx(() => deliver(orderId, txId));
