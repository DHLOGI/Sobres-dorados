// Utilidades HTTP mínimas: router, cuerpo JSON, errores y límite de peticiones.
export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const fail = (status, message) => { throw new HttpError(status, message); };

const routes = [];
/** opts: { auth: 'user'|'admin', maxBody, noCsrf } */
export function route(method, pattern, handler, opts = {}) {
  const keys = [];
  const regex = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)'))}$`);
  routes.push({ method, regex, keys, handler, opts });
}
export function match(method, pathname) {
  for (const r of routes) {
    const m = r.method === method && r.regex.exec(pathname);
    if (m) return { ...r, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
  }
  return null;
}
export async function readJson(req, max) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) fail(413, 'El archivo o la petición es demasiado grande.');
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return body && typeof body === 'object' ? body : fail(400, 'JSON inválido.');
  } catch { return fail(400, 'JSON inválido.'); }
}

const hits = new Map();
export function rateLimit(key, max, windowMs) {
  const t = Date.now();
  const recent = (hits.get(key) || []).filter((x) => t - x < windowMs);
  if (recent.length >= max) fail(429, 'Demasiados intentos. Espera un momento.');
  recent.push(t);
  hits.set(key, recent);
  if (hits.size > 5000) hits.clear();
}

export const str = (v, label, { min = 1, max = 200 } = {}) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (s.length < min || s.length > max) fail(400, `${label}: debe tener entre ${min} y ${max} caracteres.`);
  return s;
};
export const num = (v, label, { min, max, int = true }) => {
  const n = Number(v);
  if (v === '' || v === null || v === undefined || !Number.isFinite(n) || n < min || n > max || (int && !Number.isInteger(n))) {
    fail(400, `${label}: valor fuera de rango (${min} a ${max}).`);
  }
  return n;
};
