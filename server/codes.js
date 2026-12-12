// Generación del código de serie: COD-XX-XX00X0XX0X0000
//   L = letra, 0 = dígito. Para cambiar el formato basta con editar TEMPLATE.
import { randomInt } from 'node:crypto';
import { run } from './db.js';

export const TEMPLATE = 'COD-LL-LL00L0LL0L0000';
const BODY_START = 4; // "COD-" es literal
export const CODE_REGEX = new RegExp(
  '^' + TEMPLATE.slice(0, BODY_START) + TEMPLATE.slice(BODY_START).replace(/L/g, '[A-Z]').replace(/0/g, '\\d') + '$');

export const randomCode = () =>
  TEMPLATE.slice(0, BODY_START) + TEMPLATE.slice(BODY_START)
    .replace(/[L0]/g, (c) => (c === 'L' ? String.fromCharCode(65 + randomInt(26)) : String(randomInt(10))));

/** Reserva un código único (la clave primaria impide colisiones). */
export function issueCode(generate = randomCode) {
  for (let i = 0; i < 20; i++) {
    const code = generate();
    if (run('INSERT OR IGNORE INTO issued_codes (codigo_serie) VALUES (?)', code).changes) return code;
  }
  throw new Error('No fue posible generar un código único.');
}
