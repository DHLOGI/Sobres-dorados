// Tiquetes Dorados, notificaciones y ajustes (borrar cuenta).
import { h, money, when, field, action, toast } from '../dom.js';
import { api, post } from '../api.js';
import { state, refresh } from '../app.js';

export async function tickets() {
  const { tickets: list } = await api('/api/tickets');
  const reload = () => dispatchEvent(new HashChangeEvent('hashchange'));
  const freeProduct = (t) => {
    const options = state.config.packs.filter((p) => p.price <= t.cap && !p.unavailable);
    if (!options.length) return h('p', { class: 'muted' }, `No hay sobres disponibles de hasta ${money(t.cap)} en este momento.`);
    const select = h('select', { 'aria-label': 'Sobre' }, options.map((p) => h('option', { value: p.id }, `${p.name} (${money(p.price)})`)));
    return h('div', { class: 'row' }, select, h('button', {
      class: 'btn small', type: 'button',
      onclick: action(async () => {
        const { order } = await post(`/api/tickets/${t.code}/redeem`, { packId: select.value });
        location.hash = `#/abrir/${order.id}`;
      }),
    }, 'Canjear gratis'));
  };
  const request = (t) => {
    const form = h('form', {
      onsubmit: action(async () => {
        await post(`/api/tickets/${t.code}/messages`, { body: form.elements.body.value });
        toast('Mensaje enviado al administrador.');
        reload();
      }),
    }, field(t.messages.length ? 'Responder' : 'Describe lo que quieres editar o solicitar', { name: 'body', multiline: true, required: true, minlength: 5, maxlength: 1500, rows: 3 }),
      h('button', { class: 'btn small', type: 'submit' }, 'Enviar'));
    return form;
  };
  return h('div', {}, h('h1', {}, '✦ Mis Tiquetes Dorados'),
    state.config.freePacksRollTicket ? null : h('p', { class: 'muted' }, 'Los sobres obtenidos con un tiquete no traen un tiquete nuevo.'),
    list.length ? list.map((t) => h('article', { class: 'panel ticket' },
      h('h3', {}, t.ticket === 'producto_gratis' ? `Producto gratis hasta ${money(t.cap)}` : 'Edición o solicitud personalizada'),
      h('p', { class: 'muted' }, `${t.code} · carta ${t.name}`),
      t.messages.map((m) => h('p', { class: `msg ${m.author}` }, h('b', {}, m.author === 'admin' ? 'Administrador: ' : 'Tú: '), m.body)),
      t.redeemed ? h('p', { class: 'badge' }, 'Canjeado') : t.ticket === 'producto_gratis' ? freeProduct(t) : request(t)))
      : h('p', { class: 'muted' }, 'Aún no tienes tiquetes.'));
}

export async function notifications() {
  const { notifications: list } = await api('/api/notifications');
  await post('/api/notifications/read');
  state.unread = 0;
  return h('div', {}, h('h1', {}, 'Notificaciones'),
    list.length ? list.map((n) => h('article', { class: `panel note${n.read_at ? '' : ' unread'}` },
      h('h3', {}, n.title), h('p', { class: 'pre' }, n.body), h('time', { class: 'muted' }, when(n.created_at))))
      : h('p', { class: 'muted' }, 'No tienes mensajes.'));
}

export function settings() {
  const zone = h('section', { class: 'panel danger' });
  const start = () => zone.replaceChildren(h('h2', {}, 'Borrar cuenta'),
    h('p', {}, 'Se borran tu cuenta, cartas, códigos asociados, tiquetes y notificaciones. No se puede deshacer. Se conservan sin tus datos personales el valor y la fecha de tus pagos.'),
    h('button', { class: 'btn danger-btn', type: 'button', onclick: confirmStep }, 'Borrar cuenta'));
  async function confirmStep() {
    let captchaId;
    const img = h('img', { alt: 'CAPTCHA: escribe los 5 dígitos', width: 210, height: 62 });
    const load = async () => { const c = await api('/api/captcha'); captchaId = c.id; img.src = c.image; form.elements.captcha.value = ''; };
    const form = h('form', {
      onsubmit: action(async () => {
        try {
          await post('/api/account/delete', { confirm: form.elements.confirm.value, captchaId, captcha: form.elements.captcha.value });
        } catch (e) { await load(); throw e; }
        await refresh();
        location.hash = '#/';
        toast('Tu cuenta fue eliminada y tu sesión se cerró.');
      }),
    },
      field('Escribe delete o DELETE (exactamente, sin espacios)', { name: 'confirm', required: true, autocomplete: 'off', pattern: 'delete|DELETE' }),
      img, h('button', { class: 'link', type: 'button', onclick: () => load() }, 'Otro CAPTCHA'),
      field('Dígitos de la imagen', { name: 'captcha', required: true, inputmode: 'numeric', autocomplete: 'off' }),
      h('button', { class: 'btn danger-btn', type: 'submit' }, 'Eliminar definitivamente'),
      h('button', { class: 'btn ghost', type: 'button', onclick: start }, 'Cancelar'));
    zone.replaceChildren(h('h2', {}, 'Confirmar borrado'), form);
    await load();
  }
  start();
  return h('div', {}, h('h1', {}, 'Ajustes'),
    h('section', { class: 'panel' }, h('p', {}, h('b', {}, state.user.name)), h('p', { class: 'muted' }, state.user.email)),
    state.user.role === 'admin' ? null : zone);
}
