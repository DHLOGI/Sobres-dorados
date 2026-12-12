import { config } from '../config.js';
import { all, one, run, setting, now, log, maskEmail } from '../db.js';
import { route, fail, str, rateLimit } from '../http.js';
import { hashPassword, checkPassword, startSession, endSession, currentUser, publicUser, verifyGoogleToken } from '../auth.js';
import { availability } from '../packs.js';
import { applyTransaction, validWompiEvent } from '../payments.js';

export const packView = (p) => ({
  id: p.id, name: p.name, price: p.price_cop, cards: p.card_count, ticketProb: p.ticket_prob,
  freeCap: p.free_cap_cop, color: p.color, cover: p.cover_image && `/media/${p.cover_image}`,
  unavailable: availability(p),
});

route('GET', '/api/config', ({ req }) => ({
  siteName: config.siteName,
  googleClientId: config.googleClientId,
  paymentProvider: config.paymentProvider,
  freeProductShare: Number(setting('free_product_share')),
  freePacksRollTicket: setting('free_packs_roll_ticket') === '1',
  packs: all('SELECT * FROM packs ORDER BY position').map(packView),
  user: publicUser(currentUser(req)),
}));

const readEmail = (v) => {
  const email = str(v, 'Correo', { max: 120 }).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : fail(400, 'Correo inválido.');
};

route('POST', '/api/register', ({ body, res, ip }) => {
  rateLimit(`reg:${ip}`, 10, 36e5);
  const email = readEmail(body.email);
  const name = str(body.name, 'Nombre', { min: 2, max: 60 });
  const password = str(body.password, 'Contraseña', { min: 8, max: 100 });
  if (one('SELECT 1 FROM users WHERE email=?', email)) fail(409, 'Ese correo ya tiene cuenta. Inicia sesión.');
  const { lastInsertRowid } = run('INSERT INTO users (email,name,password_hash,created_at) VALUES (?,?,?,?)',
    email, name, hashPassword(password), now());
  const user = one('SELECT * FROM users WHERE id=?', Number(lastInsertRowid));
  startSession(res, user.id);
  log('cuenta_creada', user.id, { correo: maskEmail(email) });
  return { user: publicUser(user) };
});

route('POST', '/api/login', ({ body, res, ip }) => {
  rateLimit(`login:${ip}`, 10, 5 * 60e3);
  const email = readEmail(body.email);
  const user = one('SELECT * FROM users WHERE email=?', email);
  if (!user || !checkPassword(String(body.password || ''), user.password_hash)) fail(401, 'Correo o contraseña incorrectos.');
  if (user.banned) fail(403, 'Esta cuenta está suspendida.');
  startSession(res, user.id);
  return { user: publicUser(user) };
});

route('POST', '/api/google', async ({ body, res, ip }) => {
  rateLimit(`login:${ip}`, 10, 5 * 60e3);
  const claims = await verifyGoogleToken(body.credential);
  const email = claims.email.toLowerCase();
  let user = one('SELECT * FROM users WHERE google_sub=?', claims.sub);
  if (!user) {
    user = one('SELECT * FROM users WHERE email=?', email);
    if (user?.role === 'admin') fail(403, 'El administrador entra con correo y contraseña.');
    if (user) {
      // El correo del registro manual no estaba verificado: al vincular Google se
      // anula la contraseña y las sesiones previas (evita robo por pre-registro).
      run('UPDATE users SET google_sub=?, password_hash=NULL WHERE id=?', claims.sub, user.id);
      run('DELETE FROM sessions WHERE user_id=?', user.id);
    } else {
      run('INSERT INTO users (email,name,google_sub,created_at) VALUES (?,?,?,?)',
        email, String(claims.name || email.split('@')[0]).slice(0, 60), claims.sub, now());
      log('cuenta_creada', null, { correo: maskEmail(email), via: 'google' });
    }
    user = one('SELECT * FROM users WHERE google_sub=?', claims.sub);
  }
  if (user.banned) fail(403, 'Esta cuenta está suspendida.');
  startSession(res, user.id);
  return { user: publicUser(user) };
});

route('POST', '/api/logout', ({ req, res }) => { endSession(req, res); return { ok: true }; });

// Webhook de Wompi: se autentica con la firma del evento, no con sesión.
route('POST', '/api/pagos/wompi/eventos', ({ body }) => {
  if (config.paymentProvider !== 'wompi') fail(404, 'No disponible.');
  if (!validWompiEvent(body)) fail(401, 'Firma inválida.');
  if (body.event === 'transaction.updated') applyTransaction(body.data.transaction);
  return { ok: true };
}, { noCsrf: true });
