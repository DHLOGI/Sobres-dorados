// Pruebas de extremo a extremo contra el servidor real, con una base temporal.
// Las imágenes de prueba son rectángulos de color (ninguna persona).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';

const dir = mkdtempSync(path.join(tmpdir(), 'sobres-'));
const PORT = 3999, WPORT = 3998;
const ADMIN = { email: 'admin@test.local', password: 'clave-de-prueba-123' };
const servers = [];

function png(r, g, b) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(8 + data.length + 4);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), 8 + data.length);
    return out;
  };
  const ihdr = Buffer.from([0, 0, 0, 5, 0, 0, 0, 7, 8, 2, 0, 0, 0]);
  const row = Buffer.from([0, ...Array(5).fill([r, g, b]).flat()]);
  const file = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(Array(7).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
  return `data:image/png;base64,${file.toString('base64')}`;
}

async function start(port, extra = {}, data = dir) {
  const child = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, PORT: String(port), DATA_DIR: data, ADMIN_EMAIL: ADMIN.email, ADMIN_PASSWORD: ADMIN.password, PAYMENT_PROVIDER: 'sim', NODE_ENV: 'development', ...extra },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  servers.push(child);
  await new Promise((ok, ko) => { child.stdout.once('data', ok); child.once('exit', ko); });
}

function client(port = PORT) {
  let cookie = '';
  return async (url, { method = 'GET', body, headers = {} } = {}) => {
    const res = await fetch(`http://localhost:${port}${url}`, {
      method, body: body && JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', 'X-App': '1', Cookie: cookie, ...headers },
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, ...(await res.json()) };
  };
}
const post = (c, url, body = {}) => c(url, { method: 'POST', body });
const put = (c, url, body) => c(url, { method: 'PUT', body });

const admin = client(), ana = client(), beto = client();
let db, anaId;

before(async () => { await start(PORT); db = new DatabaseSync(path.join(dir, 'app.db')); });
after(() => { db.close(); servers.forEach((s) => s.kill()); rmSync(dir, { recursive: true, force: true }); });

const cardBody = (name, eligible, packs) => ({
  name, rarity: 'Rara', ticketEligible: eligible, codePosition: 84, consent: true, consentNote: 'prueba automática',
  frontData: png(200, 50, 50), backData: png(50, 50, 200), packs: packs.map((packId) => ({ packId, weight: 10 })),
});
const ALL = ['bronce', 'plata', 'epico', 'oro', 'galaxia'];
async function buy(c, packId) {
  const r = await post(c, '/api/orders', { packId });
  assert.equal(r.status, 200, r.error);
  const paid = await post(c, '/api/pagos/simular', { reference: r.order.reference, approve: true });
  assert.equal(paid.order.status, 'pagado');
  return paid.order;
}
const forcePack = (id, prob) => db.prepare('UPDATE packs SET ticket_prob=? WHERE id=?').run(prob, id);

test('catálogo vacío: no se vende nada', async () => {
  assert.equal((await post(ana, '/api/register', { email: 'ana@test.local', name: 'Ana', password: 'secreta123' })).status, 200);
  anaId = db.prepare("SELECT id FROM users WHERE email='ana@test.local'").get().id;
  const r = await post(ana, '/api/orders', { packId: 'bronce' });
  assert.equal(r.status, 409);
});

test('seguridad básica: CSRF, rol admin, imágenes falsas, consentimiento', async () => {
  assert.equal((await ana('/api/admin/dashboard')).status, 403);
  assert.equal((await ana('/api/logout', { method: 'POST', headers: { 'X-App': '' } })).status, 403);
  assert.equal((await post(admin, '/api/login', ADMIN)).status, 200);
  const fake = { ...cardBody('x', false, ['oro']), frontData: `data:image/png;base64,${Buffer.from('<svg/>').toString('base64')}` };
  assert.equal((await post(admin, '/api/admin/cards', fake)).status, 400);
  assert.equal((await post(admin, '/api/admin/cards', { ...cardBody('x', false, ['oro']), consent: false })).status, 400);
});

test('compra: cantidades, formato y unicidad de códigos', async () => {
  assert.equal((await post(admin, '/api/admin/cards', cardBody('Prueba A', false, ALL))).status, 200);
  assert.equal((await post(ana, '/api/orders', { packId: 'bronce' })).status, 409, 'sin carta apta no se vende');
  assert.equal((await post(admin, '/api/admin/cards', cardBody('Prueba B', true, ALL))).status, 200);
  forcePack('bronce', 0);
  const order = await buy(ana, 'bronce');
  assert.equal((await ana('/api/collection')).cards.length, 0, 'sin abrir no se revelan');
  const { cards } = await post(ana, `/api/orders/${order.id}/open`);
  assert.equal(cards.length, 15);
  for (const c of cards) assert.match(c.code, /^COD-[A-Z]{2}-[A-Z]{2}\d{2}[A-Z]\d[A-Z]{2}\d[A-Z]\d{4}$/);
  assert.equal(new Set(cards.map((c) => c.code)).size, 15);
  assert.ok(cards.every((c) => c.ticket === 'ninguno'));
  const again = await post(ana, '/api/pagos/simular', { reference: order.reference, approve: true });
  assert.equal(again.order.status, 'pagado');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM owned_cards').get().n, 15, 'no se duplica');
});

test('alerta al superar 15 cartas el mismo día + mensaje al usuario', async () => {
  let d = await admin('/api/admin/dashboard');
  assert.equal(d.alerts.length, 0, '15 exactas no alertan');
  forcePack('galaxia', 0);
  await buy(ana, 'galaxia');
  d = await admin('/api/admin/dashboard');
  assert.equal(d.alerts[0].card_total, 18);
  assert.equal(d.topBuyers[0].total, 28000);
  await post(admin, `/api/admin/users/${anaId}/message`, { title: 'Aviso', body: 'Actividad inusual' });
  assert.equal((await ana('/api/notifications')).notifications[0].title, 'Aviso');
  assert.equal((await admin('/api/admin/users/search?q=an')).status, 400);
  assert.equal((await admin('/api/admin/users/search?q=%25%25%25')).users.length, 0);
  assert.equal((await admin('/api/admin/users/search?q=ana@')).users.length, 1);
});

test('tiquete de producto gratis: tope, canje único y propiedad', async () => {
  forcePack('oro', 100);
  await put(admin, '/api/admin/settings', { free_product_share: 100, unusual_threshold: 15, free_packs_roll_ticket: 0 });
  const order = await buy(ana, 'oro');
  const { cards } = await post(ana, `/api/orders/${order.id}/open`);
  const winners = cards.filter((c) => c.ticket !== 'ninguno');
  assert.equal(winners.length, 1);
  assert.equal(winners[0].name, 'Prueba B');
  assert.equal((await admin(`/api/admin/users/search?q=${winners[0].code.toLowerCase()}`)).users[0]?.id, anaId);
  const { code, cap } = winners[0];
  assert.equal(cap, 10000);
  await post(beto, '/api/register', { email: 'beto@test.local', name: 'Beto', password: 'secreta123' });
  assert.equal((await post(beto, `/api/tickets/${code}/redeem`, { packId: 'bronce' })).status, 404);
  assert.equal((await post(ana, `/api/tickets/${code}/redeem`, { packId: 'oro' })).status, 409);
  const ok = await post(ana, `/api/tickets/${code}/redeem`, { packId: 'bronce' });
  assert.equal(ok.order.source, 'canje');
  assert.equal((await post(ana, `/api/tickets/${code}/redeem`, { packId: 'bronce' })).status, 409);
});

test('tiquete de edición: conversación y cierre', async () => {
  await put(admin, '/api/admin/settings', { free_product_share: 0, unusual_threshold: 15, free_packs_roll_ticket: 0 });
  const order = await buy(ana, 'oro');
  const { cards } = await post(ana, `/api/orders/${order.id}/open`);
  const { code } = cards.find((c) => c.ticket === 'edicion_solicitud');
  assert.equal((await post(ana, `/api/tickets/${code}/messages`, { body: 'Quiero otro color' })).status, 200);
  assert.equal((await admin('/api/admin/dashboard')).requests.length, 1);
  assert.equal((await post(admin, `/api/admin/tickets/${code}/reply`, { body: 'Hecho', close: true })).status, 200);
  assert.equal((await ana('/api/tickets')).tickets.find((t) => t.code === code).redeemed, true);
});

test('borrar cuenta: palabra exacta, CAPTCHA, sesión y datos', async () => {
  const cap = await ana('/api/captcha');
  assert.ok(cap.image.startsWith('data:image/svg+xml'));
  assert.equal((await post(ana, '/api/account/delete', { confirm: 'Delete', captchaId: cap.id, captcha: '0' })).status, 400);
  assert.equal((await post(ana, '/api/account/delete', { confirm: 'delete', captchaId: cap.id, captcha: 'xxxxx' })).status, 400);
  // La respuesta no se puede leer del servidor: se reconstruye desde los trazos del SVG.
  const next = await ana('/api/captcha');
  const answer = solve(next.image);
  const res = await post(ana, '/api/account/delete', { confirm: 'DELETE', captchaId: next.id, captcha: answer });
  assert.equal(res.status, 200, res.error);
  assert.equal((await ana('/api/notifications')).status, 401);
  for (const table of ['users', 'owned_cards', 'notifications', 'alerts']) {
    const column = table === 'users' ? 'id' : 'user_id';
    assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${table} WHERE ${column}=?`).get(anaId).n, 0, table);
  }
  assert.equal(db.prepare("SELECT COUNT(*) n FROM orders WHERE user_email='ana@test.local'").get().n, 0);
  const log = (await admin('/api/admin/dashboard')).logs.find((l) => l.type === 'cuenta_eliminada');
  assert.equal(log.user_id, anaId);
  assert.ok(!JSON.stringify(log).includes('ana@test.local'));
});

test('banear cierra la sesión e impide entrar', async () => {
  const { users } = await admin('/api/admin/users/search?q=beto');
  await post(admin, `/api/admin/users/${users[0].id}/ban`, { banned: true });
  assert.equal((await beto('/api/notifications')).status, 401);
  assert.equal((await post(beto, '/api/login', { email: 'beto@test.local', password: 'secreta123' })).status, 403);
});

test('webhook de Wompi: firma, monto e idempotencia', async () => {
  const data = mkdtempSync(path.join(tmpdir(), 'sobres-w-'));
  await start(WPORT, { PAYMENT_PROVIDER: 'wompi', WOMPI_PUBLIC_KEY: 'pub_test_x', WOMPI_INTEGRITY_SECRET: 'int', WOMPI_EVENTS_SECRET: 'evt' }, data);
  const a = client(WPORT), u = client(WPORT);
  await post(a, '/api/login', ADMIN);
  await post(a, '/api/admin/cards', cardBody('Prueba', true, ALL));
  await post(u, '/api/register', { email: 'w@test.local', name: 'Wen', password: 'secreta123' });
  const { order, checkout } = await post(u, '/api/orders', { packId: 'plata' });
  const url = new URL(checkout.url);
  assert.equal(url.searchParams.get('signature:integrity'), createHash('sha256').update(`${order.reference}600000COPint`).digest('hex'));
  assert.equal((await post(u, '/api/pagos/simular', { reference: order.reference, approve: true })).status, 404);

  const event = (amount, secret = 'evt', reference = order.reference) => {
    const transaction = { id: '1-2-3', status: 'APPROVED', amount_in_cents: amount, reference, currency: 'COP' };
    const checksum = createHash('sha256').update(`${transaction.id}${transaction.status}${amount}1700000000${secret}`).digest('hex');
    return { event: 'transaction.updated', data: { transaction }, timestamp: 1700000000,
      signature: { properties: ['transaction.id', 'transaction.status', 'transaction.amount_in_cents'], checksum } };
  };
  const hook = (body) => a('/api/pagos/wompi/eventos', { method: 'POST', body, headers: { 'X-App': '' } });
  const wdb = new DatabaseSync(path.join(data, 'app.db'));
  const count = () => wdb.prepare('SELECT COUNT(*) n FROM owned_cards').get().n;
  assert.equal((await hook(event(600000, 'falso'))).status, 401);
  assert.equal(count(), 0);
  assert.equal((await hook(event(600000))).status, 200);
  assert.equal((await hook(event(600000))).status, 200);
  assert.equal(count(), 12);
  const second = (await post(u, '/api/orders', { packId: 'oro' })).order;
  await hook(event(100, 'evt', second.reference));
  assert.equal(count(), 12);
  assert.equal(wdb.prepare('SELECT status FROM orders WHERE reference=?').get(second.reference).status, 'revisar');
  wdb.close();
  rmSync(data, { recursive: true, force: true });
});

/** Lector por comparación de plantillas (solo para la prueba). */
function solve(dataUrl) {
  const svg = Buffer.from(dataUrl.split(',')[1], 'base64').toString();
  const lines = [...svg.matchAll(/M(-?[\d.]+) (-?[\d.]+)L(-?[\d.]+) (-?[\d.]+)/g)].map((m) => m.slice(1).map(Number));
  const SEG = { a: [0, 0, 1, 0], b: [1, 0, 1, 1], c: [1, 1, 1, 2], d: [0, 2, 1, 2], e: [0, 1, 0, 2], f: [0, 0, 0, 1], g: [0, 1, 1, 1] };
  const DIGITS = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
  return Array.from({ length: 5 }, (_, i) => {
    const mine = lines.filter(([x1, , x2]) => Math.floor(((x1 + x2) / 2 - 9) / 38) === i);
    let best = { cost: Infinity };
    DIGITS.forEach((segs, digit) => {
      if (segs.length !== mine.length) return;
      for (let dx = -3; dx <= 3; dx++) for (let dy = -5; dy <= 5; dy++) for (let skew = -5; skew <= 5; skew++) {
        const cost = [...segs].reduce((sum, name) => {
          const [a, b, c, d] = SEG[name];
          const x = (u, v) => 18 + i * 38 + dx + u * 20 + skew * (1 - v / 2);
          const y = (v) => 14 + dy + v * 17;
          return sum + Math.min(...mine.map((l) => (l[0] - x(a, b)) ** 2 + (l[1] - y(b)) ** 2 + (l[2] - x(c, d)) ** 2 + (l[3] - y(d)) ** 2));
        }, 0);
        if (cost < best.cost) best = { cost, digit };
      }
    });
    return best.digit;
  }).join('');
}
