// Sesiones, contraseñas (scrypt) y verificación del ID token de Google.
import { createHash, createPublicKey, randomBytes, scryptSync, timingSafeEqual, verify } from 'node:crypto';
import { config } from './config.js';
import { db, one, run, now } from './db.js';
import { fail } from './http.js';

const SESSION_DAYS = 14;
export const sha256 = (s) => createHash('sha256').update(s).digest('hex');

export function hashPassword(password) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${scryptSync(password, salt, 64).toString('hex')}`;
}
export function checkPassword(password, stored) {
  if (!stored) return false;
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(scryptSync(password, Buffer.from(salt, 'hex'), 64), Buffer.from(hash, 'hex'));
}

const cookie = (value, maxAge) =>
  `sid=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${config.production ? '; Secure' : ''}`;

export function startSession(res, userId) {
  const token = randomBytes(32).toString('base64url');
  run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
  run('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)',
    sha256(token), userId, Date.now() + SESSION_DAYS * 864e5);
  res.setHeader('Set-Cookie', cookie(token, SESSION_DAYS * 86400));
}
const readToken = (req) => /(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie || '')?.[1];

export function currentUser(req) {
  const token = readToken(req);
  if (!token) return null;
  return one(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
              WHERE s.token_hash=? AND s.expires_at>? AND u.banned=0`, sha256(token), Date.now()) || null;
}
export function endSession(req, res) {
  const token = readToken(req);
  if (token) run('DELETE FROM sessions WHERE token_hash=?', sha256(token));
  res.setHeader('Set-Cookie', cookie('', 0));
}
export const publicUser = (u) => u && ({
  id: u.id, email: u.email, name: u.name, role: u.role, hasPassword: Boolean(u.password_hash),
});

let jwks = { at: 0, keys: [] };
export async function verifyGoogleToken(idToken) {
  if (!config.googleClientId) fail(503, 'Google no está configurado.');
  const [h, p, s] = String(idToken).split('.');
  if (!s) fail(401, 'Token de Google inválido.');
  const header = JSON.parse(Buffer.from(h, 'base64url'));
  const claims = JSON.parse(Buffer.from(p, 'base64url'));
  if (Date.now() - jwks.at > 36e5 || !jwks.keys.some((k) => k.kid === header.kid)) {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/certs');
    jwks = { at: Date.now(), keys: (await res.json()).keys };
  }
  const jwk = jwks.keys.find((k) => k.kid === header.kid);
  const ok = jwk && header.alg === 'RS256' &&
    verify('RSA-SHA256', Buffer.from(`${h}.${p}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(s, 'base64url')) &&
    claims.aud === config.googleClientId &&
    ['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss) &&
    claims.exp * 1000 > Date.now() && claims.email_verified === true;
  if (!ok) fail(401, 'No se pudo verificar la cuenta de Google.');
  return claims;
}

export function ensureAdmin() {
  const { adminEmail, adminPassword } = config;
  if (!adminEmail || !adminPassword) return;
  const existing = one('SELECT role FROM users WHERE email=?', adminEmail);
  if (existing) {
    // No se asciende una cuenta registrada por un tercero con el correo del admin.
    if (existing.role !== 'admin') console.warn('AVISO: ADMIN_EMAIL ya existe como usuario normal; no se modificó.');
    return;
  }
  if (adminPassword.length < 10) throw new Error('ADMIN_PASSWORD debe tener al menos 10 caracteres.');
  db.prepare("INSERT INTO users (email,name,password_hash,role,created_at) VALUES (?,?,?,'admin',?)")
    .run(adminEmail, 'Administrador', hashPassword(adminPassword), now());
}
