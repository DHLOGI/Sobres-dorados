import { config } from '../config.js';
import { all, one, run, tx, now, setting } from '../db.js';
import { route, fail, str, rateLimit } from '../http.js';
import { endSession } from '../auth.js';
import { createCaptcha, solveCaptcha } from '../captcha.js';
import { createOrder, deliver, deliverInTx } from '../packs.js';
import { checkout, confirmWithWompi } from '../payments.js';
import { deleteAccount } from '../accounts.js';

const auth = { auth: 'user' };
export const cardView = (c) => ({
  code: c.codigo_serie, name: c.carta_nombre, rarity: c.rareza, packId: c.sobre_id, cardId: c.carta_id,
  front: `/media/${c.front_image}`, back: `/media/${c.back_image}`, codePosition: c.code_position,
  boughtAt: c.fecha_compra, ticket: c.tiquete_tipo, cap: c.tope_cop, redeemed: Boolean(c.canjeado),
});
const orderView = (o) => ({
  id: o.id, reference: o.reference, packId: o.pack_id, packName: o.pack_name, price: o.price_cop,
  cards: o.card_count, status: o.status, source: o.source, createdAt: o.created_at, opened: Boolean(o.opened_at),
});
const myOrder = (user, id) => one('SELECT * FROM orders WHERE id=? AND user_id=?', Number(id), user.id) || fail(404, 'Pedido no encontrado.');
const myTicket = (user, code) => {
  const c = one('SELECT * FROM owned_cards WHERE codigo_serie=? AND user_id=?', code, user.id);
  return c && c.tiquete_tipo !== 'ninguno' ? c : fail(404, 'No tienes un tiquete con ese código.');
};

route('POST', '/api/orders', ({ user, body }) => {
  rateLimit(`buy:${user.id}`, 20, 10 * 60e3);
  const order = createOrder(user, String(body.packId), { provider: config.paymentProvider });
  return { order: orderView(order), checkout: checkout(order) };
}, auth);

// Solo en modo de pruebas: aprueba o rechaza como lo haría la pasarela.
route('POST', '/api/pagos/simular', ({ user, body }) => {
  if (config.paymentProvider !== 'sim') fail(404, 'No disponible.');
  const order = one('SELECT * FROM orders WHERE reference=? AND user_id=?', String(body.reference), user.id) || fail(404, 'Pedido no encontrado.');
  if (order.status !== 'pendiente') return { order: orderView(order) };
  if (body.approve) return { order: orderView(deliverInTx(order.id, `SIM-${order.id}`)) };
  run("UPDATE orders SET status='rechazado' WHERE id=?", order.id);
  return { order: orderView({ ...order, status: 'rechazado' }) };
}, auth);

route('POST', '/api/orders/confirm', async ({ user, body }) => {
  const reference = String(body.reference);
  const find = () => one('SELECT * FROM orders WHERE reference=? AND user_id=?', reference, user.id) || fail(404, 'Pedido no encontrado.');
  if (find().status === 'pendiente' && body.txId) await confirmWithWompi(String(body.txId), reference);
  return { order: orderView(find()) };
}, auth);

route('GET', '/api/orders', ({ user }) => ({
  orders: all("SELECT * FROM orders WHERE user_id=? AND status!='pendiente' ORDER BY id DESC", user.id).map(orderView),
}), auth);

route('POST', '/api/orders/:id/open', ({ user, params }) => {
  const order = myOrder(user, params.id);
  if (order.status !== 'pagado') fail(409, 'Este sobre todavía no está pagado.');
  run('UPDATE orders SET opened_at=COALESCE(opened_at,?) WHERE id=?', now(), order.id);
  return { order: orderView({ ...order, opened_at: 1 }), cards: all('SELECT * FROM owned_cards WHERE order_id=?', order.id).map(cardView) };
}, auth);

route('GET', '/api/collection', ({ user }) => ({
  cards: all(`SELECT c.* FROM owned_cards c JOIN orders o ON o.id=c.order_id
              WHERE c.user_id=? AND o.opened_at IS NOT NULL ORDER BY c.fecha_compra DESC`, user.id).map(cardView),
}), auth);

route('GET', '/api/tickets', ({ user }) => ({
  tickets: all(`SELECT c.* FROM owned_cards c JOIN orders o ON o.id=c.order_id
      WHERE c.user_id=? AND c.tiquete_tipo!='ninguno' AND o.opened_at IS NOT NULL ORDER BY c.fecha_compra DESC`, user.id)
    .map((c) => ({ ...cardView(c), messages: all('SELECT author,body,created_at FROM ticket_messages WHERE codigo_serie=? ORDER BY id', c.codigo_serie) })),
}), auth);

route('POST', '/api/tickets/:code/redeem', ({ user, params, body }) => tx(() => {
  const card = myTicket(user, params.code);
  if (card.tiquete_tipo !== 'producto_gratis') fail(409, 'Ese tiquete no es de producto gratis.');
  if (card.canjeado) fail(409, 'Este tiquete ya fue canjeado.');
  const pack = one('SELECT * FROM packs WHERE id=?', String(body.packId)) || fail(404, 'Sobre no encontrado.');
  if (pack.price_cop > card.tope_cop) fail(409, 'Ese sobre supera el tope de tu tiquete.');
  const order = createOrder(user, pack.id, { source: 'canje', provider: 'tiquete' });
  const delivered = deliver(order.id, card.codigo_serie);
  if (delivered.status !== 'pagado') fail(409, 'No fue posible entregar el sobre. Inténtalo más tarde.');
  run('UPDATE owned_cards SET canjeado=1 WHERE codigo_serie=?', card.codigo_serie);
  return { order: orderView(delivered), rollsTicket: setting('free_packs_roll_ticket') === '1' };
}), auth);

route('POST', '/api/tickets/:code/messages', ({ user, params, body }) => {
  rateLimit(`msg:${user.id}`, 20, 36e5);
  const card = myTicket(user, params.code);
  if (card.tiquete_tipo !== 'edicion_solicitud') fail(409, 'Ese tiquete no permite solicitudes.');
  if (card.canjeado) fail(409, 'Esta solicitud ya fue cerrada.');
  run("INSERT INTO ticket_messages (codigo_serie,author,body,created_at) VALUES (?,'user',?,?)",
    card.codigo_serie, str(body.body, 'Mensaje', { min: 5, max: 1500 }), now());
  return { ok: true };
}, auth);

route('GET', '/api/notifications', ({ user }) => ({
  notifications: all('SELECT id,title,body,created_at,read_at FROM notifications WHERE user_id=? ORDER BY id DESC LIMIT 100', user.id),
}), auth);
route('POST', '/api/notifications/read', ({ user }) => {
  run('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL', now(), user.id);
  return { ok: true };
}, auth);

route('GET', '/api/captcha', ({ user }) => createCaptcha(user.id), auth);

route('POST', '/api/account/delete', ({ user, body, req, res }) => {
  rateLimit(`del:${user.id}`, 8, 10 * 60e3);
  if (user.role === 'admin') fail(403, 'La cuenta de administrador no se borra desde aquí.');
  // Se acepta exactamente "delete" o "DELETE" (sin espacios ni otras variantes).
  if (body.confirm !== 'delete' && body.confirm !== 'DELETE') fail(400, 'Escribe exactamente delete o DELETE.');
  if (!solveCaptcha(body.captchaId, body.captcha, user.id)) fail(400, 'CAPTCHA incorrecto o vencido.');
  endSession(req, res);
  deleteAccount(user.id, 'usuario');
  return { ok: true };
}, auth);
