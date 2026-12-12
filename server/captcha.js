// CAPTCHA propio: 5 dígitos dibujados como trazos irregulares en SVG (sin texto legible
// en el código). Es una barrera básica; para mayor seguridad usar Turnstile/reCAPTCHA.
import { randomBytes, randomInt } from 'node:crypto';
import { sha256 } from './auth.js';

const store = new Map(); // id -> { answer, userId, expires }
const SEGMENTS = { a: [0, 0, 1, 0], b: [1, 0, 1, 1], c: [1, 1, 1, 2], d: [0, 2, 1, 2], e: [0, 1, 0, 2], f: [0, 0, 0, 1], g: [0, 1, 1, 1] };
const DIGITS = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
const jitter = (n) => randomInt(-n, n + 1);

export function createCaptcha(userId) {
  let answer = '';
  const paths = [];
  for (let i = 0; i < 5; i++) {
    const d = randomInt(10);
    answer += d;
    const ox = 18 + i * 38 + jitter(3), oy = 14 + jitter(5), skew = jitter(5);
    for (const seg of DIGITS[d]) {
      const [x1, y1, x2, y2] = SEGMENTS[seg];
      const px = (x, y) => ox + x * 20 + skew * (1 - y / 2) + jitter(2);
      const py = (y) => oy + y * 17 + jitter(2);
      paths.push(`M${px(x1, y1)} ${py(y1)}L${px(x2, y2)} ${py(y2)}`);
    }
  }
  for (let i = 0; i < 6; i++) paths.push(`M${randomInt(210)} ${randomInt(62)}q${jitter(30)} ${jitter(20)} ${jitter(40)} ${jitter(12)}`);
  paths.sort(() => randomInt(3) - 1);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 62" width="210" height="62"><rect width="210" height="62" fill="#fff"/><path d="${paths.join('')}" fill="none" stroke="#222" stroke-width="2.4" stroke-linecap="round"/></svg>`;

  for (const [k, v] of store) if (v.expires < Date.now() || v.userId === userId) store.delete(k);
  const id = randomBytes(16).toString('hex');
  store.set(id, { answer: sha256(answer), userId, expires: Date.now() + 5 * 60e3 });
  return { id, image: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}` };
}
/** Un solo uso: acierte o falle, el reto se descarta. */
export function solveCaptcha(id, answer, userId) {
  const item = store.get(id);
  store.delete(id);
  return Boolean(item && item.userId === userId && item.expires > Date.now() && item.answer === sha256(String(answer).trim()));
}
