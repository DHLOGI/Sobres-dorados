import { h, toast } from './dom.js';
import { api, post } from './api.js';
import { landing } from './views/landing.js';
import { authView } from './views/auth.js';
import { shop, openPack, collection, printView, simulatedPayment, paymentReturn } from './views/shop.js';
import { tickets, notifications, settings } from './views/account.js';
import { admin } from './views/admin.js';

export const state = { config: null, user: null, unread: 0 };

export async function refresh() {
  state.config = await api('/api/config');
  state.user = state.config.user;
  state.unread = state.user ? (await api('/api/notifications')).notifications.filter((n) => !n.read_at).length : 0;
  document.title = state.config.siteName;
}

function drawNav(current) {
  const link = (hash, icon, label, count) => h('a', { href: hash, class: current === hash.slice(2) ? 'on' : '' },
    h('span', { 'aria-hidden': 'true' }, icon), h('em', {}, label), count ? h('b', { class: 'count' }, String(count)) : null);
  const u = state.user;
  document.getElementById('nav').replaceChildren(
    h('a', { href: '#/', class: 'brand' }, '✦ ', state.config.siteName),
    link('#/', '⌂', 'Inicio'),
    ...(u ? [
      link('#/tienda', '▣', 'Tienda'), link('#/coleccion', '▤', 'Colección'), link('#/tiquetes', '✦', 'Tiquetes'),
      link('#/notificaciones', '◉', 'Avisos', state.unread), link('#/ajustes', '⚙', 'Ajustes'),
      u.role === 'admin' ? link('#/admin', '◆', 'Admin') : null,
      h('button', { class: 'link', type: 'button', onclick: async () => { await post('/api/logout'); await refresh(); location.hash = '#/'; render(); } }, 'Salir'),
    ] : [link('#/entrar', '→', 'Entrar')]).filter(Boolean));
}

let turn = 0;
async function render() {
  const mine = ++turn;
  const [name = '', a, b] = location.hash.replace(/^#\//, '').split('/');
  const routes = {
    '': landing, entrar: authView, tienda: shop, abrir: () => openPack(a), coleccion: collection, imprimir: () => printView(a),
    'pago-simulado': () => simulatedPayment(a), tiquetes: tickets, notificaciones: notifications, ajustes: settings,
    admin: () => admin(a, b),
  };
  const main = document.getElementById('view');
  if (!routes[name]) return (location.hash = '#/');
  if (!state.user && !['', 'entrar'].includes(name)) return (location.hash = '#/entrar');
  if (name === 'admin' && state.user.role !== 'admin') return (location.hash = '#/');
  try {
    const view = await routes[name]();
    if (mine !== turn) return;
    main.replaceChildren(view);
    drawNav(name);
    scrollTo(0, 0);
  } catch (e) { toast(e.message, true); }
}

(async () => {
  await refresh();
  addEventListener('hashchange', render);
  // Regreso desde la pasarela: /?pedido=REF&id=TRANSACCION
  const q = new URLSearchParams(location.search);
  if (q.get('pedido') && state.user) {
    history.replaceState(null, '', '/');
    document.getElementById('view').replaceChildren(paymentReturn(q.get('pedido'), q.get('id')));
    drawNav('tienda');
  } else render();
})();
