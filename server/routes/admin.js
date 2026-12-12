// API del panel de administrador. Todas las rutas exigen rol admin.
import { all, one, run, tx, now, setting, log, maskEmail } from '../db.js';
import { route, fail, str, num, rateLimit } from '../http.js';
import { CODE_REGEX } from '../codes.js';
import { saveImage } from '../uploads.js';
import { availability, deliverInTx } from '../packs.js';
import { deleteAccount } from '../accounts.js';
import { cardView } from './user.js';

const admin = { auth: 'admin' };
const upload = { auth: 'admin', maxBody: 15 * 1024 * 1024 };

const cardRow = (c) => ({
  id: c.id, name: c.name, rarity: c.rarity, front: `/media/${c.front_image}`, back: `/media/${c.back_image}`,
  ticketEligible: Boolean(c.ticket_eligible), codePosition: c.code_position, consentNote: c.consent_note,
  packs: all('SELECT pack_id AS packId, weight FROM card_packs WHERE card_id=?', c.id),
});

route('GET', '/api/admin/catalog', () => ({
  cards: all('SELECT * FROM cards WHERE archived=0 ORDER BY id DESC').map(cardRow),
  packs: all('SELECT * FROM packs ORDER BY position').map((p) => ({ ...p, unavailable: availability(p) })),
  settings: Object.fromEntries(all('SELECT key,value FROM settings').map((s) => [s.key, Number(s.value)])),
}), admin);

function readCard(body) {
  const data = {
    name: str(body.name, 'Nombre', { max: 80 }),
    rarity: str(body.rarity, 'Rareza', { max: 30 }),
    eligible: body.ticketEligible ? 1 : 0,
    position: num(body.codePosition ?? 84, 'Posición del código', { min: 4, max: 92, int: false }),
    consent: str(body.consentNote, 'Soporte de autorización de imagen', { min: 5, max: 300 }),
    packs: Array.isArray(body.packs) ? body.packs : [],
  };
  if (body.consent !== true) fail(400, 'Confirma que tienes autorización de la persona (mayor de edad) que aparece en la carta.');
  if (!data.packs.length) fail(400, 'Asigna la carta al menos a un sobre.');
  data.packs = data.packs.map((p) => {
    if (!one('SELECT 1 FROM packs WHERE id=?', String(p.packId))) fail(400, 'Sobre inválido.');
    return { packId: String(p.packId), weight: num(p.weight, 'Peso', { min: 0.01, max: 100000, int: false }) };
  });
  return data;
}
const savePacks = (cardId, packs) => {
  run('DELETE FROM card_packs WHERE card_id=?', cardId);
  for (const p of packs) run('INSERT INTO card_packs (card_id,pack_id,weight) VALUES (?,?,?)', cardId, p.packId, p.weight);
};

route('POST', '/api/admin/cards', ({ body, user }) => {
  const d = readCard(body);
  const front = saveImage(body.frontData, 'Imagen delantera');
  const back = saveImage(body.backData, 'Imagen trasera');
  return tx(() => {
    const id = Number(run(`INSERT INTO cards (name,rarity,front_image,back_image,ticket_eligible,code_position,consent_note,created_at)
      VALUES (?,?,?,?,?,?,?,?)`, d.name, d.rarity, front, back, d.eligible, d.position, d.consent, now()).lastInsertRowid);
    savePacks(id, d.packs);
    log('carta_creada', user.id, { carta: id });
    return { id };
  });
}, upload);

route('PUT', '/api/admin/cards/:id', ({ body, params, user }) => {
  const card = one('SELECT * FROM cards WHERE id=? AND archived=0', Number(params.id)) || fail(404, 'Carta no encontrada.');
  const d = readCard(body);
  const front = body.frontData ? saveImage(body.frontData, 'Imagen delantera') : card.front_image;
  const back = body.backData ? saveImage(body.backData, 'Imagen trasera') : card.back_image;
  return tx(() => {
    run('UPDATE cards SET name=?,rarity=?,front_image=?,back_image=?,ticket_eligible=?,code_position=?,consent_note=? WHERE id=?',
      d.name, d.rarity, front, back, d.eligible, d.position, d.consent, card.id);
    savePacks(card.id, d.packs);
    log('carta_editada', user.id, { carta: card.id });
    return { id: card.id };
  });
}, upload);

// Archivar: la carta sale de los sobres, pero quienes ya la tienen la conservan.
route('DELETE', '/api/admin/cards/:id', ({ params, user }) => {
  if (!run('UPDATE cards SET archived=1 WHERE id=?', Number(params.id)).changes) fail(404, 'Carta no encontrada.');
  log('carta_archivada', user.id, { carta: Number(params.id) });
  return { ok: true };
}, admin);

route('PUT', '/api/admin/packs/:id', ({ params, body, user }) => {
  const pack = one('SELECT * FROM packs WHERE id=?', params.id) || fail(404, 'Sobre no encontrado.');
  const cover = body.coverData ? saveImage(body.coverData, 'Portada') : pack.cover_image;
  run('UPDATE packs SET price_cop=?,card_count=?,ticket_prob=?,free_cap_cop=?,active=?,cover_image=? WHERE id=?',
    num(body.price_cop, 'Precio', { min: 1500, max: 5_000_000 }),
    num(body.card_count, 'Cartas por sobre', { min: 1, max: 60 }),
    num(body.ticket_prob, 'Probabilidad', { min: 0, max: 100, int: false }),
    num(body.free_cap_cop, 'Tope de producto gratis', { min: 0, max: 5_000_000 }),
    body.active ? 1 : 0, cover, pack.id);
  log('sobre_editado', user.id, { sobre: pack.id, precio: body.price_cop, probabilidad: body.ticket_prob });
  return { ok: true };
}, upload);

route('PUT', '/api/admin/settings', ({ body, user }) => {
  const values = {
    free_product_share: num(body.free_product_share, '% producto gratis', { min: 0, max: 100 }),
    unusual_threshold: num(body.unusual_threshold, 'Umbral', { min: 1, max: 10000 }),
    free_packs_roll_ticket: num(body.free_packs_roll_ticket, 'Tiquetes en canjes', { min: 0, max: 1 }),
  };
  for (const [k, v] of Object.entries(values)) run('UPDATE settings SET value=? WHERE key=?', String(v), k);
  log('ajustes_editados', user.id, values);
  return { ok: true };
}, admin);

// Panel: top compradores, alertas, log y pendientes. NO existe un listado general de cuentas.
route('GET', '/api/admin/dashboard', () => ({
  topBuyers: all(`SELECT u.id, u.name, u.email, u.banned, COUNT(*) AS packs, SUM(o.card_count) AS cards, SUM(o.price_cop) AS total
    FROM orders o JOIN users u ON u.id=o.user_id WHERE o.status='pagado' AND o.source='compra'
    GROUP BY u.id ORDER BY total DESC LIMIT 10`),
  alerts: all(`SELECT a.id, a.day, a.card_total, u.id AS userId, u.name, u.email FROM alerts a
    JOIN users u ON u.id=a.user_id WHERE a.resolved=0 ORDER BY a.updated_at DESC LIMIT 50`),
  logs: all('SELECT * FROM logs ORDER BY id DESC LIMIT 200').map((l) => ({ ...l, detail: JSON.parse(l.detail) })),
  requests: all(`SELECT c.codigo_serie AS code, c.carta_nombre AS card, u.id AS userId, u.name FROM owned_cards c
    JOIN users u ON u.id=c.user_id WHERE c.tiquete_tipo='edicion_solicitud' AND c.canjeado=0
    AND EXISTS (SELECT 1 FROM ticket_messages m WHERE m.codigo_serie=c.codigo_serie) LIMIT 50`)
    .map((r) => ({ ...r, messages: all('SELECT author,body,created_at FROM ticket_messages WHERE codigo_serie=? ORDER BY id', r.code) })),
  review: all("SELECT id,reference,pack_name,price_cop,user_id FROM orders WHERE status='revisar' ORDER BY id DESC LIMIT 50"),
}), admin);

route('POST', '/api/admin/alerts/:id/resolve', ({ params }) => {
  run('UPDATE alerts SET resolved=1 WHERE id=?', Number(params.id));
  return { ok: true };
}, admin);

route('POST', '/api/admin/orders/:id/retry', ({ params }) => {
  const order = one("SELECT * FROM orders WHERE id=? AND status='revisar'", Number(params.id)) || fail(404, 'Pedido no encontrado.');
  return { status: deliverInTx(order.id, order.provider_tx_id).status };
}, admin);

// Búsqueda: mínimo 3 caracteres (o un código de serie) y máximo 8 resultados.
route('GET', '/api/admin/users/search', ({ query, user }) => {
  rateLimit(`search:${user.id}`, 60, 60e3);
  const q = str(query.get('q'), 'Búsqueda', { min: 3, max: 120 }).toLowerCase();
  if (CODE_REGEX.test(q.toUpperCase())) {
    return { users: all(`SELECT u.id,u.name,u.email,u.banned FROM owned_cards c JOIN users u ON u.id=c.user_id
      WHERE c.codigo_serie=?`, q.toUpperCase()) };
  }
  const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
  return { users: all(`SELECT id,name,email,banned FROM users WHERE role='user'
    AND (lower(email) LIKE ? ESCAPE '\\' OR lower(name) LIKE ? ESCAPE '\\') LIMIT 8`, like, like) };
}, admin);

const findUser = (id) => one("SELECT * FROM users WHERE id=? AND role='user'", Number(id)) || fail(404, 'Usuario no encontrado.');

route('GET', '/api/admin/users/:id', ({ params }) => {
  const u = findUser(params.id);
  return {
    user: { id: u.id, name: u.name, email: u.email, banned: Boolean(u.banned), createdAt: u.created_at },
    orders: all('SELECT reference,pack_name,price_cop,card_count,status,source,created_at,paid_at FROM orders WHERE user_id=? ORDER BY id DESC LIMIT 100', u.id),
    cards: all('SELECT * FROM owned_cards WHERE user_id=? ORDER BY fecha_compra DESC LIMIT 500', u.id).map(cardView),
  };
}, admin);

const notify = (userId, title, body) =>
  run('INSERT INTO notifications (user_id,title,body,created_at) VALUES (?,?,?,?)', userId, title, body, now());

route('POST', '/api/admin/users/:id/message', ({ params, body, user }) => {
  const u = findUser(params.id);
  notify(u.id, str(body.title, 'Asunto', { max: 100 }), str(body.body, 'Mensaje', { max: 2000 }));
  log('mensaje_enviado', u.id, { admin: user.id });
  return { ok: true };
}, admin);

route('POST', '/api/admin/users/:id/ban', ({ params, body }) => {
  const u = findUser(params.id);
  run('UPDATE users SET banned=? WHERE id=?', body.banned ? 1 : 0, u.id);
  if (body.banned) run('DELETE FROM sessions WHERE user_id=?', u.id);
  log(body.banned ? 'cuenta_baneada' : 'cuenta_reactivada', u.id, { correo: maskEmail(u.email) });
  return { ok: true };
}, admin);

route('DELETE', '/api/admin/users/:id', ({ params }) => {
  deleteAccount(findUser(params.id).id, 'admin');
  return { ok: true };
}, admin);

route('POST', '/api/admin/tickets/:code/reply', ({ params, body }) => tx(() => {
  const card = one("SELECT * FROM owned_cards WHERE codigo_serie=? AND tiquete_tipo='edicion_solicitud'", params.code) || fail(404, 'Tiquete no encontrado.');
  if (card.canjeado) fail(409, 'La solicitud ya está cerrada.');
  const text = str(body.body, 'Respuesta', { max: 1500 });
  run("INSERT INTO ticket_messages (codigo_serie,author,body,created_at) VALUES (?,'admin',?,?)", card.codigo_serie, text, now());
  if (body.close) run('UPDATE owned_cards SET canjeado=1 WHERE codigo_serie=?', card.codigo_serie);
  notify(card.user_id, body.close ? 'Tu solicitud fue completada' : 'Respuesta a tu Tiquete Dorado', `${card.codigo_serie}\n${text}`);
  log('tiquete_respondido', card.user_id, { codigo: card.codigo_serie, cerrado: Boolean(body.close) });
  return { ok: true };
}), admin);
