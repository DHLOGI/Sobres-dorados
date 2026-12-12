# Sobres Dorados

Sobres coleccionables digitales e imprimibles, con cartas 3D, códigos de serie únicos, pagos y panel de administración.

## Subir a GitHub
1. En github.com crea un repositorio **vacío** (sin README), por ejemplo `sobres-dorados`.
2. Desde esta carpeta, que ya trae el historial git:
   ```bash
   git remote add origin https://github.com/DHLOGI/Sobres-dorados.git
   git push -u origin main
   ```
Nunca subas `.env` ni la carpeta `data/` (ya están en `.gitignore`).

## Demostración en GitHub Pages
En el repositorio: **Settings → Pages → Deploy from a branch → `main` / `/docs`**.
La dirección queda como `https://dhlogi.github.io/Sobres-dorados/`.
En el plan gratuito de GitHub, Pages requiere que el repositorio sea público.

La demo solo muestra la portada, el sobre 3D y una carta de muestra. **La plataforma completa no funciona en GitHub Pages**, porque necesita un servidor Node y una base de datos: publícala en un hosting de Node con HTTPS y disco persistente (comando de arranque `npm start`, variables de `.env.example`).

Si cambias `public/` o `demo/`, ejecuta `npm run demo` y sube `docs/`.

## Probar en tu computador
Requiere **Node 22.13 o superior**. No hay que instalar paquetes.

1. Copia `.env.example` como `.env` y escribe `ADMIN_EMAIL` y `ADMIN_PASSWORD` (10+ caracteres).
2. `npm start` y abre http://localhost:3000
3. Entra como admin → **Admin → Cartas** y sube tu primera carta (frente y reverso). El catálogo empieza vacío.
4. Para que todos los sobres se vendan: asigna cartas a cada sobre y marca al menos una como apta para Tiquete Dorado.
5. Crea una cuenta normal, compra y aprueba el pago simulado.

`npm test` corre las pruebas de extremo a extremo.

## Google
En Google Cloud crea un ID de cliente OAuth "Aplicación web", agrega tu dominio (y `http://localhost:3000`) como origen autorizado y ponlo en `GOOGLE_CLIENT_ID`.

## Wompi
1. En `.env`: `PAYMENT_PROVIDER=wompi` y las llaves de **pruebas** (pública, integridad, eventos).
2. En el panel de Wompi registra la URL de eventos `https://TU-DOMINIO/api/pagos/wompi/eventos` (debe ser pública; en local usa un túnel).
3. Haz una compra con tarjeta y otra con PSE en sandbox antes de usar llaves de producción.
4. En producción: `WOMPI_API_URL=https://production.wompi.co/v1`.

## Antes de publicar
- [ ] Concepto de un abogado sobre juegos de suerte y azar (Ley 643 de 2001, Coljuegos).
- [ ] Autorización escrita de cada persona que aparece en una carta; política de datos (Ley 1581) y términos con reembolsos.
- [ ] `NODE_ENV=production` detrás de HTTPS.
- [ ] Si usas un proxy inverso, ajustar el límite de peticiones (hoy usa la IP de la conexión).
- [ ] Cambiar el CAPTCHA propio por Turnstile o reCAPTCHA.
- [ ] Copias de seguridad de la carpeta `data/`.

## No incluido
Recuperación de contraseña y verificación de correo (requieren un servicio de envío).
