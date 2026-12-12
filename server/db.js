// Base de datos SQLite (módulo nativo de Node). Para escalar, este es el único
// archivo con el esquema: se puede portar a PostgreSQL.
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { config } from './config.js';

export const db = new DatabaseSync(path.join(config.dataDir, 'app.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,      -- AUTOINCREMENT: un id borrado no se reutiliza
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT,
  google_sub TEXT UNIQUE,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  banned INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS packs (
  id TEXT PRIMARY KEY,                        -- bronce, plata, epico, oro, galaxia
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  price_cop INTEGER NOT NULL,
  card_count INTEGER NOT NULL,
  ticket_prob REAL NOT NULL,                  -- % por sobre (0-100)
  free_cap_cop INTEGER NOT NULL,              -- tope del tiquete de producto gratis
  color TEXT NOT NULL,
  cover_image TEXT,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  rarity TEXT NOT NULL,
  front_image TEXT NOT NULL,
  back_image TEXT NOT NULL,
  ticket_eligible INTEGER NOT NULL DEFAULT 0,
  code_position REAL NOT NULL DEFAULT 84,     -- altura del código en el reverso (%)
  consent_note TEXT NOT NULL,                 -- soporte de autorización de imagen
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS card_packs (
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  pack_id TEXT NOT NULL REFERENCES packs(id),
  weight REAL NOT NULL CHECK (weight > 0),
  PRIMARY KEY (card_id, pack_id)
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reference TEXT NOT NULL UNIQUE,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  user_email TEXT, user_name TEXT,
  pack_id TEXT NOT NULL, pack_name TEXT NOT NULL,
  -- foto de las condiciones al momento de comprar:
  price_cop INTEGER NOT NULL, card_count INTEGER NOT NULL,
  ticket_prob REAL NOT NULL, free_cap_cop INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'compra' CHECK (source IN ('compra','canje')),
  status TEXT NOT NULL DEFAULT 'pendiente'
    CHECK (status IN ('pendiente','pagado','rechazado','revisar')),
  provider TEXT NOT NULL,
  provider_tx_id TEXT,
  created_at TEXT NOT NULL,
  paid_at TEXT,
  opened_at TEXT
);
-- Registro de códigos emitidos: nunca se borra, así ningún código se repite.
CREATE TABLE IF NOT EXISTS issued_codes (codigo_serie TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS owned_cards (
  codigo_serie TEXT PRIMARY KEY REFERENCES issued_codes(codigo_serie),
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  sobre_id TEXT NOT NULL,
  carta_id INTEGER NOT NULL,
  carta_nombre TEXT NOT NULL,
  rareza TEXT NOT NULL,
  front_image TEXT NOT NULL,
  back_image TEXT NOT NULL,
  code_position REAL NOT NULL,
  fecha_compra TEXT NOT NULL,
  tiquete_tipo TEXT NOT NULL DEFAULT 'ninguno'
    CHECK (tiquete_tipo IN ('ninguno','producto_gratis','edicion_solicitud')),
  tope_cop INTEGER,
  canjeado INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_owned_user ON owned_cards(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL, body TEXT NOT NULL,
  created_at TEXT NOT NULL, read_at TEXT
);
CREATE TABLE IF NOT EXISTS ticket_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  codigo_serie TEXT NOT NULL REFERENCES owned_cards(codigo_serie) ON DELETE CASCADE,
  author TEXT NOT NULL CHECK (author IN ('user','admin')),
  body TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day TEXT NOT NULL,                          -- día en hora de Colombia
  card_total INTEGER NOT NULL,
  resolved INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  UNIQUE (user_id, day)
);
CREATE TABLE IF NOT EXISTS logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL, type TEXT NOT NULL, user_id INTEGER, detail TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);

// Valores iniciales (solo si no existen). El catálogo de cartas empieza VACÍO.
const seedPack = db.prepare(`INSERT OR IGNORE INTO packs
  (id,name,position,price_cop,card_count,ticket_prob,free_cap_cop,color) VALUES (?,?,?,?,?,?,?,?)`);
[
  ['bronce', 'Bronce', 1, 3000, 15, 4, 5000, '#b87333'],
  ['plata', 'Plata', 2, 6000, 12, 10, 5000, '#9aa7b4'],
  ['epico', 'Épico', 3, 10000, 10, 18, 10000, '#8b5cf6'],
  ['oro', 'Oro', 4, 15000, 6, 28, 10000, '#d4a017'],
  ['galaxia', 'Galaxia', 5, 25000, 3, 45, 15000, '#2563eb'],
].forEach((p) => seedPack.run(...p));
const seedSetting = db.prepare('INSERT OR IGNORE INTO settings (key,value) VALUES (?,?)');
seedSetting.run('free_product_share', '70'); // % de tiquetes que son "producto gratis"
seedSetting.run('unusual_threshold', '15');  // alerta si supera este número de cartas en un día
seedSetting.run('free_packs_roll_ticket', '0');

/** Ejecuta fn dentro de una transacción (todo o nada). */
export function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
export const one = (sql, ...a) => db.prepare(sql).get(...a);
export const all = (sql, ...a) => db.prepare(sql).all(...a);
export const run = (sql, ...a) => db.prepare(sql).run(...a);
export const setting = (key) => one('SELECT value FROM settings WHERE key=?', key)?.value;
export const now = () => new Date().toISOString();
/** Fecha calendario en Colombia (YYYY-MM-DD). */
export const bogotaDay = (iso = now()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date(iso));
export function log(type, userId, detail) {
  run('INSERT INTO logs (created_at,type,user_id,detail) VALUES (?,?,?,?)',
    now(), type, userId ?? null, JSON.stringify(detail));
}
/** Los logs nunca guardan el correo completo. */
export const maskEmail = (e = '') => e.replace(/^(.{2})[^@]*/, '$1***');
