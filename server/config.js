// Configuración central, leída de variables de entorno (y de .env si existe).
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(ROOT, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);
const env = process.env;

export const config = {
  siteName: env.SITE_NAME || 'Sobres Dorados',
  port: Number(env.PORT || 3000),
  publicUrl: (env.PUBLIC_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, ''),
  production: env.NODE_ENV === 'production',
  dataDir: env.DATA_DIR || path.join(ROOT, 'data'),
  adminEmail: (env.ADMIN_EMAIL || '').trim().toLowerCase(),
  adminPassword: env.ADMIN_PASSWORD || '',
  googleClientId: env.GOOGLE_CLIENT_ID || '',
  paymentProvider: env.PAYMENT_PROVIDER || 'sim',
  wompi: {
    publicKey: env.WOMPI_PUBLIC_KEY || '',
    integritySecret: env.WOMPI_INTEGRITY_SECRET || '',
    eventsSecret: env.WOMPI_EVENTS_SECRET || '',
    apiUrl: env.WOMPI_API_URL || 'https://sandbox.wompi.co/v1',
    checkoutUrl: env.WOMPI_CHECKOUT_URL || 'https://checkout.wompi.co/p/',
  },
};
config.uploadDir = path.join(config.dataDir, 'uploads');
mkdirSync(config.uploadDir, { recursive: true });

if (config.production && config.paymentProvider === 'sim') {
  throw new Error('PAYMENT_PROVIDER=sim no está permitido en producción (regalaría sobres).');
}
if (config.paymentProvider === 'wompi') {
  for (const k of ['publicKey', 'integritySecret', 'eventsSecret']) {
    if (!config.wompi[k]) throw new Error(`Falta la credencial de Wompi: ${k}`);
  }
}
