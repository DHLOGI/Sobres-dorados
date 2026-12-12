// Tienda, pago, apertura del sobre, colección e impresión.
import { h, money, when, action, toast } from '../dom.js';
import { api, post } from '../api.js';
import { card3d, pack3d, backFace } from '../card3d.js';
import { state, refresh } from '../app.js';
import { packTile } from './landing.js';

export async function shop() {
  await refresh();
  const { orders } = await api('/api/orders');
  const buy = async (pack, e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const { checkout } = await post('/api/orders', { packId: pack.id });
      location.href = checkout.url;
    } catch (err) { toast(err.message, true); btn.disabled = false; }
  };
  const paid = orders.filter((o) => o.status === 'pagado');
  return h('div', {},
    h('h1', {}, `Hola, ${state.user.name}`),
    h('h2', {}, 'Comprar sobres'),
    h('p', { class: 'muted' }, 'Pago con tarjeta o PSE. El sobre llega a tu cuenta apenas se aprueba.'),
    h('div', { class: 'carousel' }, state.config.packs.map((p) => packTile(p, 'Comprar', (e) => buy(p, e)))),
    h('h2', {}, 'Mis sobres'),
    paid.length ? h('ul', { class: 'list' }, paid.map((o) => h('li', {},
      h('span', {}, h('strong', {}, o.packName), ` · ${o.cards} cartas · ${o.source === 'canje' ? 'canje de tiquete' : money(o.price)} · ${when(o.createdAt)}`),
      h('span', {},
        h('a', { class: 'btn small', href: `#/abrir/${o.id}` }, o.opened ? 'Ver cartas' : 'Abrir sobre'),
        o.opened ? h('a', { class: 'btn ghost small', href: `#/imprimir/${o.id}` }, 'Imprimir') : null))))
      : h('p', { class: 'muted' }, 'Todavía no tienes sobres.'));
}

export function simulatedPayment(reference) {
  const pay = (approve) => action(async () => {
    const { order } = await post('/api/pagos/simular', { reference, approve });
    location.hash = order.status === 'pagado' ? `#/abrir/${order.id}` : '#/tienda';
    toast(order.status === 'pagado' ? '¡Pago aprobado!' : 'Pago rechazado.', order.status !== 'pagado');
  });
  return h('div', { class: 'auth panel' }, h('h1', {}, 'Pago de prueba'),
    h('p', {}, 'Modo simulado: no se mueve dinero. Con PAYMENT_PROVIDER=wompi aquí se abre el checkout real.'),
    h('p', { class: 'muted' }, reference),
    h('button', { class: 'btn big', type: 'button', onclick: pay(true) }, 'Aprobar pago'),
    h('button', { class: 'btn ghost', type: 'button', onclick: pay(false) }, 'Rechazar pago'));
}

/** Regreso desde Wompi: espera la confirmación (webhook o consulta directa). */
export function paymentReturn(reference, txId) {
  const status = h('p', {}, 'Confirmando tu pago…');
  const box = h('div', { class: 'auth panel' }, h('h1', {}, 'Tu pedido'), status, h('a', { href: '#/tienda', class: 'btn ghost' }, 'Ir a mis sobres'));
  let tries = 0;
  const poll = async () => {
    try {
      const { order } = await post('/api/orders/confirm', { reference, txId });
      if (order.status === 'pagado') return (location.hash = `#/abrir/${order.id}`);
      if (order.status === 'rechazado') return (status.textContent = 'El pago fue rechazado. No se generó ningún sobre.');
      if (order.status === 'revisar') return (status.textContent = 'Recibimos el pago y el administrador debe revisar la entrega.');
    } catch (e) { status.textContent = e.message; }
    if (++tries < 20 && box.isConnected) setTimeout(poll, 3000);
    else status.textContent = 'El pago sigue pendiente (PSE puede tardar). El sobre aparecerá en “Mis sobres” cuando se apruebe.';
  };
  setTimeout(poll, 0);
  return box;
}

const cardItem = (c, extra = {}) => h('div', { class: 'card-item' },
  card3d({ ...c, ...extra }),
  h('strong', {}, c.name), h('span', { class: 'muted' }, c.rarity),
  c.ticket !== 'ninguno' ? h('a', { class: 'badge', href: '#/tiquetes' }, c.ticket === 'producto_gratis' ? '✦ Tiquete: producto gratis' : '✦ Tiquete: edición personalizada') : null);

export async function openPack(id) {
  const { orders } = await api('/api/orders');
  const order = orders.find((o) => o.id === Number(id));
  if (!order) return h('p', {}, 'Sobre no encontrado.');
  const root = h('div', { class: 'opening' });
  const grid = (cards) => root.replaceChildren(
    h('h1', {}, `Sobre ${order.packName}`),
    h('p', {}, h('a', { class: 'btn ghost small', href: `#/imprimir/${order.id}` }, 'Imprimir estas cartas')),
    h('div', { class: 'grid' }, cards.map((c) => cardItem(c))));

  if (order.opened) { grid((await post(`/api/orders/${id}/open`)).cards); return root; }

  const pack = state.config.packs.find((p) => p.id === order.packId);
  let busy = false;
  const open = async () => {
    if (busy) return;
    busy = true;
    try {
      const { cards } = await post(`/api/orders/${id}/open`);
      stage.classList.add('tearing');
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      setTimeout(() => reveal(cards, 0), reduced ? 0 : 1300);
    } catch (e) { toast(e.message, true); busy = false; }
  };
  const reveal = (cards, i) => {
    const last = i === cards.length - 1;
    root.replaceChildren(h('p', { class: 'eyebrow' }, `Carta ${i + 1} de ${cards.length}`),
      h('div', { class: 'reveal' }, cardItem(cards[i])),
      h('button', { class: 'btn big', type: 'button', onclick: () => (last ? grid(cards) : reveal(cards, i + 1)) }, last ? 'Ver todas' : 'Siguiente carta'),
      h('button', { class: 'link', type: 'button', onclick: () => grid(cards) }, 'Saltar'));
  };
  const stage = pack3d({ ...pack, cards: order.cards }, { onTap: open });
  root.append(h('h1', {}, `Sobre ${order.packName}`), h('p', { class: 'muted' }, 'Arrástralo para moverlo. Tócalo o pulsa el botón para abrirlo.'),
    stage, h('button', { class: 'btn big', type: 'button', onclick: open }, 'Abrir sobre'));
  return root;
}

export async function collection() {
  const { cards } = await api('/api/collection');
  return h('div', {}, h('h1', {}, 'Mi colección'),
    cards.length ? h('div', { class: 'grid' }, cards.map((c) => cardItem(c)))
      : h('p', { class: 'muted' }, 'Aquí aparecerán las cartas de los sobres que abras.'));
}

export async function printView(id) {
  const { cards } = await post(`/api/orders/${id}/open`);
  const sheets = [];
  for (let i = 0; i < cards.length; i += 9) {
    const page = cards.slice(i, i + 9);
    // Reversos en espejo por filas: coinciden al imprimir a doble cara (borde largo).
    const mirrored = [];
    for (let r = 0; r < page.length; r += 3) {
      const row = page.slice(r, r + 3);
      while (row.length < 3) row.push(null);
      mirrored.push(...row.reverse());
    }
    sheets.push(
      h('div', { class: 'sheet' }, page.map((c) => h('div', { class: 'print-card' }, h('img', { src: c.front, alt: c.name })))),
      h('div', { class: 'sheet' }, mirrored.map((c) => (c ? h('div', { class: 'print-card' }, backFace(c.back, c.code, c.codePosition)) : h('div')))));
  }
  return h('div', { class: 'print' },
    h('div', { class: 'no-print' }, h('h1', {}, 'Imprimir'),
      h('p', {}, 'Tamaño de papel carta o A4, escala 100%, “gráficos de fondo” activado y doble cara por el borde largo.'),
      h('button', { class: 'btn', type: 'button', onclick: () => window.print() }, 'Imprimir o guardar PDF')),
    sheets);
}
