import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import path from 'node:path';
import { config, ROOT } from './config.js';
import { match, readJson, HttpError } from './http.js';
import { currentUser, ensureAdmin } from './auth.js';
import './routes/public.js';
import './routes/user.js';
import './routes/admin.js';

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg' };
const CSP = "default-src 'self'; img-src 'self' data: blob:; script-src 'self' https://accounts.google.com/gsi/client; " +
  "style-src 'self' https://accounts.google.com/gsi/style; frame-src https://accounts.google.com/gsi/; " +
  "connect-src 'self' https://accounts.google.com/gsi/; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";

function serveFile(res, base, rel, cache) {
  const file = path.join(base, rel);
  if (!file.startsWith(base + path.sep) || !MIME[path.extname(file)]) return false;
  try { if (!statSync(file).isFile()) return false; } catch { return false; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)], 'Cache-Control': cache });
  createReadStream(file).pipe(res);
  return true;
}

async function handle(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy', CSP);
  const url = new URL(req.url, 'http://localhost');
  const json = (status, data) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  };
  try {
    if (url.pathname.startsWith('/api/')) {
      const r = match(req.method, url.pathname) || (() => { throw new HttpError(404, 'No encontrado.'); })();
      // CSRF: un sitio ajeno no puede enviar esta cabecera sin permiso CORS.
      if (req.method !== 'GET' && !r.opts.noCsrf && req.headers['x-app'] !== '1') throw new HttpError(403, 'Petición no permitida.');
      const user = r.opts.auth ? currentUser(req) : null;
      if (r.opts.auth && !user) throw new HttpError(401, 'Inicia sesión para continuar.');
      if (r.opts.auth === 'admin' && user.role !== 'admin') throw new HttpError(403, 'Solo para administradores.');
      const body = req.method === 'GET' ? {} : await readJson(req, r.opts.maxBody || 100_000);
      const out = await r.handler({ req, res, body, user, params: r.params, query: url.searchParams, ip: req.socket.remoteAddress });
      return json(200, out);
    }
    if (url.pathname.startsWith('/media/')) {
      if (serveFile(res, config.uploadDir, url.pathname.slice(7), 'public, max-age=31536000, immutable')) return;
    } else if (serveFile(res, path.join(ROOT, 'public'), url.pathname === '/' ? 'index.html' : url.pathname.slice(1), 'no-cache')) return;
    json(404, { error: 'No encontrado.' });
  } catch (err) {
    if (!(err instanceof HttpError)) console.error(err);
    if (!res.headersSent) json(err.status || 500, { error: err.status ? err.message : 'Error interno.' });
  }
}

ensureAdmin();
createServer(handle).listen(config.port, () => console.log(`${config.siteName} en ${config.publicUrl} (pagos: ${config.paymentProvider})`));
