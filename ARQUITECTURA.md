# Arquitectura

```
Navegador (HTML + CSS 3D + JS modular, sin compilación)
   │  JSON / cookie de sesión HttpOnly
Servidor Node (http nativo)
   ├─ routes/public   registro, login, Google, webhook de pago
   ├─ routes/user     compra, apertura, colección, tiquetes, avisos, borrado
   ├─ routes/admin    cartas, sobres, ajustes, usuarios, alertas, log
   ├─ packs.js        sorteo, Tiquete Dorado, entrega, actividad inusual
   ├─ codes.js        códigos únicos
   ├─ payments.js     Wompi (tarjeta/PSE) o simulador
   └─ SQLite (db.js)  + data/uploads (imágenes)
Wompi ──webhook firmado──▶ /api/pagos/wompi/eventos
```

Sin dependencias de npm.

## Flujo de compra
1. `POST /api/orders` crea un pedido `pendiente` y guarda precio, cantidad y probabilidad de ese momento.
2. El usuario paga en el checkout de Wompi (firma de integridad generada en el servidor).
3. Wompi llama al webhook. Se valida firma, referencia, monto y moneda.
4. En una sola transacción: se sortean las cartas, se emiten códigos, se registran y se revisa la actividad inusual.
   Un webhook repetido no duplica nada. Si el webhook no llega, al volver del checkout se consulta la transacción.
5. Si algo impide entregar (monto distinto, cuenta borrada, catálogo vacío) queda en `revisar` en el panel.

## Datos
| Tabla | Contenido |
|---|---|
| users, sessions | cuentas (scrypt / Google) |
| packs, cards, card_packs | catálogo y pesos |
| orders | quién, qué sobre, precio, cartas, estado, fechas |
| owned_cards | codigo_serie, user_id, sobre_id, carta_id, rareza, fecha_compra, tiquete_tipo, canjeado |
| issued_codes | todos los códigos emitidos (nunca se borran) |
| notifications, ticket_messages, alerts, logs, settings | operación |

## Reglas
- **Código:** plantilla `COD-LL-LL00L0LL0L0000` en `server/codes.js`, azar criptográfico, unicidad por clave primaria.
- **Tiquete Dorado:** probabilidad por sobre; máximo uno; solo en cartas marcadas como aptas. Si gana y no salió ninguna apta, se cambia una carta por una apta.
- **Venta bloqueada** si el sobre no tiene cartas, o promete tiquete sin cartas aptas.
- **Alerta:** más de 15 cartas compradas el mismo día (hora de Colombia); los canjes no cuentan.
- **3D:** `rotateX(a) rotateY(b)` únicamente; nunca rotateZ ni traslación al arrastrar.
- **Privacidad admin:** no hay ruta que liste todas las cuentas; la búsqueda exige 3 caracteres y devuelve máximo 8.
- **Borrado:** se elimina la cuenta y sus datos; los pedidos quedan anónimos; el log guarda el id y el correo enmascarado.

## Para escalar
PostgreSQL (cambiar `db.js`), imágenes en almacenamiento de objetos, sesiones/CAPTCHA/límites en Redis (hoy en memoria: una sola instancia).
