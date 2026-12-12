// Subida de imágenes PNG/JPG (llegan como data URL). Se valida el contenido real.
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { fail } from './http.js';

const MAX = 5 * 1024 * 1024;
export function saveImage(dataUrl, label) {
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!m) fail(400, `${label}: sube una imagen PNG o JPG.`);
  const buf = Buffer.from(m[2], 'base64');
  const isPng = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (!isPng && !isJpg) fail(400, `${label}: el archivo no es un PNG ni un JPG real.`);
  if (buf.length > MAX) fail(413, `${label}: máximo 5 MB.`);
  const name = `${randomBytes(16).toString('hex')}.${isPng ? 'png' : 'jpg'}`;
  writeFileSync(path.join(config.uploadDir, name), buf);
  return name;
}
