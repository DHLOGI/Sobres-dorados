// Panel de administrador: resumen, usuarios (solo por búsqueda), cartas y sobres.
import { h, money, when, field, action, toast } from '../dom.js';
import { api, post } from '../api.js';
import { card3d } from '../card3d.js';

const put = (path, body) => api(path, { method: 'PUT', body });
const del = (path) => api(path, { method: 'DELETE' });
const RARITIES = ['Común', 'Poco común', 'Rara', 'Épica', 'Legendaria', 'Mítica'];
const readFile = (file) => new Promise((ok, ko) => {
  if (!['image/png', 'image/jpeg'].includes(file.type)) return ko(new Error('Solo PNG o JPG.'));
  if (file.size > 5 * 1024 * 1024) return ko(new Error('Máximo 5 MB por imagen.'));
  const r = new FileReader();
  r.onload = () => ok(r.result);
  r.onerror = () => ko(new Error('No se pudo leer el archivo.'));
  r.readAsDataURL(file);
});
const table = (heads, rows, empty) => rows.length
  ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, heads.map((t) => h('th', {}, t)))),
    h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, c)))))))
  : h('p', { class: 'muted' }, empty);

export function admin(tab = 'resumen', arg) {
  const body = h('div', {}, h('p', { class: 'muted' }, 'Cargando…'));
  const tabs = h('nav', { class: 'tabs' }, [['resumen', 'Resumen'], ['usuarios', 'Buscar usuarios'], ['cartas', 'Cartas'], ['sobres', 'Sobres y ajustes']]
    .map(([id, label]) => h('a', { href: `#/admin/${id}`, class: id === tab ? 'on' : '' }, label)));
  const draw = async () => {
    try { body.replaceChildren(await ({ resumen: summary, usuarios: users, cartas: cards, sobres: packs }[tab] || summary)(draw, arg)); }
    catch (e) { body.replaceChildren(h('p', {}, e.message)); }
  };
  draw();
  return h('div', {}, h('h1', {}, 'Administración'), tabs, body);
}

const profileLink = (id, label) => h('a', { href: `#/admin/usuarios/${id}` }, label);

async function summary(redraw) {
  const d = await api('/api/admin/dashboard');
  return h('div', {},
    h('h2', {}, 'Actividad inusual'),
    table(['Usuario', 'Día', 'Cartas compradas', ''], d.alerts.map((a) => [
      profileLink(a.userId, `${a.name} (${a.email})`), a.day, a.card_total,
      h('span', {}, h('a', { class: 'btn small', href: `#/admin/usuarios/${a.userId}` }, 'Enviar mensaje'),
        h('button', { class: 'btn ghost small', type: 'button', onclick: action(async () => { await post(`/api/admin/alerts/${a.id}/resolve`); await redraw(); }) }, 'Marcar revisada'))]),
    'Sin alertas abiertas.'),
    d.review.length ? h('section', {}, h('h2', {}, 'Pagos por revisar'), table(['Referencia', 'Sobre', 'Valor', ''], d.review.map((o) => [
      o.reference, o.pack_name, money(o.price_cop),
      o.user_id ? h('button', { class: 'btn small', type: 'button', onclick: action(async () => { const r = await post(`/api/admin/orders/${o.id}/retry`); toast(`Estado: ${r.status}`); await redraw(); }) }, 'Verifiqué el pago: entregar') : 'Reembolsar en la pasarela']), '')) : null,
    h('h2', {}, 'Solicitudes de Tiquete Dorado'),
    d.requests.length ? d.requests.map((r) => {
      const form = h('form', {
        class: 'panel',
        onsubmit: action(async (e) => {
          await post(`/api/admin/tickets/${r.code}/reply`, { body: form.elements.body.value, close: e.submitter.value === 'close' });
          toast('Respuesta enviada.');
          await redraw();
        }),
      }, h('h3', {}, profileLink(r.userId, r.name), ` · ${r.card}`), h('p', { class: 'muted' }, r.code),
        r.messages.map((m) => h('p', { class: `msg ${m.author}` }, h('b', {}, m.author === 'admin' ? 'Tú: ' : 'Usuario: '), m.body)),
        field('Respuesta', { name: 'body', multiline: true, required: true, rows: 2 }),
        h('button', { class: 'btn small', type: 'submit', value: 'reply' }, 'Responder'),
        h('button', { class: 'btn ghost small', type: 'submit', value: 'close' }, 'Responder y marcar canjeado'));
      return form;
    }) : h('p', { class: 'muted' }, 'No hay solicitudes abiertas.'),
    h('h2', {}, 'Top compradores'),
    table(['Usuario', 'Sobres', 'Cartas', 'Total'], d.topBuyers.map((u) => [profileLink(u.id, `${u.name} (${u.email})`), u.packs, u.cards, money(u.total)]), 'Aún no hay compras.'),
    h('h2', {}, 'Log'),
    table(['Fecha', 'Evento', 'Usuario', 'Detalle'], d.logs.map((l) => [when(l.created_at), l.type.replaceAll('_', ' '), l.user_id ? `#${l.user_id}` : '—',
      Object.entries(l.detail).map(([k, v]) => `${k}: ${v}`).join(' · ')]), 'Sin eventos.'));
}

async function users(redraw, id) {
  const results = h('div', {});
  const search = h('form', {
    class: 'row',
    onsubmit: action(async () => {
      const { users: found } = await api(`/api/admin/users/search?q=${encodeURIComponent(search.elements.q.value)}`);
      results.replaceChildren(table(['Nombre', 'Correo', 'Estado'],
        found.map((u) => [profileLink(u.id, u.name), u.email, u.banned ? 'Baneada' : 'Activa']), 'Sin resultados.'));
    }),
  }, h('input', { name: 'q', type: 'search', placeholder: 'Correo, nombre o código COD-…', minlength: 3, required: true, 'aria-label': 'Buscar usuario' }),
    h('button', { class: 'btn', type: 'submit' }, 'Buscar'));
  const root = h('div', {}, search, h('p', { class: 'muted' }, 'Por privacidad no existe un listado de cuentas: escribe al menos 3 caracteres.'), results);
  if (!id) return root;

  const d = await api(`/api/admin/users/${id}`);
  const u = d.user;
  const message = h('form', {
    class: 'panel',
    onsubmit: action(async () => {
      await post(`/api/admin/users/${u.id}/message`, { title: message.elements.title.value, body: message.elements.body.value });
      message.reset();
      toast('Mensaje enviado a su Centro de Notificaciones.');
    }),
  }, h('h3', {}, 'Enviar mensaje'), field('Asunto', { name: 'title', required: true, maxlength: 100 }),
    field('Mensaje', { name: 'body', multiline: true, required: true, rows: 3, maxlength: 2000 }),
    h('button', { class: 'btn', type: 'submit' }, 'Enviar'));
  root.append(h('h2', {}, u.name), h('p', {}, `${u.email} · creada ${when(u.createdAt)} · ${u.banned ? 'BANEADA' : 'activa'}`),
    h('div', { class: 'row' },
      h('button', { class: 'btn ghost', type: 'button', onclick: action(async () => {
        if (!confirm(u.banned ? '¿Reactivar esta cuenta?' : '¿Banear esta cuenta?')) return;
        await post(`/api/admin/users/${u.id}/ban`, { banned: !u.banned });
        await redraw();
      }) }, u.banned ? 'Reactivar' : 'Banear'),
      h('button', { class: 'btn danger-btn', type: 'button', onclick: action(async () => {
        if (prompt('Escribe DELETE para eliminar esta cuenta y sus datos') !== 'DELETE') return;
        await del(`/api/admin/users/${u.id}`);
        toast('Cuenta eliminada.');
        location.hash = '#/admin/usuarios';
      }) }, 'Eliminar cuenta')),
    message,
    h('h3', {}, 'Compras'),
    table(['Fecha', 'Referencia', 'Sobre', 'Cartas', 'Valor', 'Estado'], d.orders.map((o) => [when(o.paid_at || o.created_at), o.reference, o.pack_name, o.card_count, money(o.price_cop), o.status]), 'Sin compras.'),
    h('h3', {}, 'Códigos'),
    table(['Código', 'Carta', 'Rareza', 'Sobre', 'Tiquete', 'Canjeado'], d.cards.map((c) => [c.code, c.name, c.rarity, c.packId, c.ticket, c.redeemed ? 'sí' : 'no']), 'Sin cartas.'));
  return root;
}

async function cards(redraw) {
  const { cards: list, packs: packList } = await api('/api/admin/catalog');
  let editing = null;
  const images = { front: null, back: null };
  const preview = h('div', { class: 'preview' });
  const paint = () => {
    const front = images.front || editing?.front, back = images.back || editing?.back;
    preview.replaceChildren(h('h3', {}, 'Vista previa'), front && back
      ? h('div', { class: 'row top' }, [false, true].map((startBack) => card3d({
        front, back, code: 'COD-AB-CD12E3FG4H5678', codePosition: Number(form.elements.codePosition.value),
        name: form.elements.name.value, startBack })))
      : h('p', { class: 'muted' }, 'Sube el frente y el reverso para ver la carta.'),
    h('p', { class: 'muted' }, 'Código de ejemplo. El real se genera al entregar cada carta. Arrastra para inclinar (solo ejes X e Y).'));
  };
  const pick = (side) => async (e) => {
    try { images[side] = e.target.files[0] ? await readFile(e.target.files[0]) : null; paint(); }
    catch (err) { e.target.value = ''; toast(err.message, true); }
  };
  const chances = h('p', { class: 'muted' });
  const packRows = packList.map((p) => {
    const on = h('input', { type: 'checkbox', 'data-pack': p.id, onchange: () => updateChances() });
    const weight = h('input', { type: 'number', value: '10', min: '0.01', step: 'any', 'aria-label': `Peso en ${p.name}`, oninput: () => updateChances() });
    return { p, on, weight, el: h('div', { class: 'row' }, h('label', { class: 'check' }, on, p.name), h('span', { class: 'muted' }, 'peso'), weight) };
  });
  function updateChances() {
    chances.textContent = packRows.filter((r) => r.on.checked).map((r) => {
      const others = list.filter((c) => c.id !== editing?.id).flatMap((c) => c.packs).filter((x) => x.packId === r.p.id).reduce((s, x) => s + x.weight, 0);
      const w = Number(r.weight.value) || 0;
      return `${r.p.name}: ${((w / (others + w)) * 100 || 0).toFixed(1)}% por cada carta sorteada`;
    }).join(' · ');
  }
  const form = h('form', {
    class: 'panel',
    onsubmit: action(async () => {
      const el = form.elements;
      const data = {
        name: el.name.value, rarity: el.rarity.value, ticketEligible: el.ticketEligible.checked,
        codePosition: Number(el.codePosition.value), consent: el.consent.checked, consentNote: el.consentNote.value,
        packs: packRows.filter((r) => r.on.checked).map((r) => ({ packId: r.p.id, weight: Number(r.weight.value) })),
        frontData: images.front || undefined, backData: images.back || undefined,
      };
      if (editing) await put(`/api/admin/cards/${editing.id}`, data);
      else await post('/api/admin/cards', data);
      toast('Carta guardada.');
      await redraw();
    }),
  },
    h('h3', {}, 'Nueva carta'),
    field('Nombre', { name: 'name', required: true, maxlength: 80 }),
    h('label', { class: 'field' }, h('span', {}, 'Rareza'), h('select', { name: 'rarity' }, RARITIES.map((r) => h('option', {}, r)))),
    h('label', { class: 'field' }, h('span', {}, 'Imagen delantera (PNG/JPG, 5:7)'), h('input', { type: 'file', name: 'frontFile', accept: 'image/png,image/jpeg', onchange: pick('front') })),
    h('label', { class: 'field' }, h('span', {}, 'Imagen trasera (PNG/JPG, 5:7)'), h('input', { type: 'file', name: 'backFile', accept: 'image/png,image/jpeg', onchange: pick('back') })),
    h('label', { class: 'field' }, h('span', {}, 'Altura del código en el reverso'), h('input', { type: 'range', name: 'codePosition', min: 4, max: 92, value: '84', onchange: () => paint() })),
    h('fieldset', {}, h('legend', {}, 'Sobres donde puede salir'), packRows.map((r) => r.el), chances),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'ticketEligible' }), 'Puede llevar Tiquete Dorado'),
    field('Soporte de autorización (p. ej. “contrato firmado 2026-03, carpeta X”)', { name: 'consentNote', required: true, minlength: 5, maxlength: 300 }),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'consent', required: true }), 'La persona es mayor de edad y autorizó el uso de su imagen y nombre en cartas que se venden.'),
    h('button', { class: 'btn', type: 'submit' }, 'Guardar carta'),
    h('button', { class: 'btn ghost', type: 'button', onclick: () => redraw() }, 'Limpiar'));

  const edit = (c) => {
    editing = c;
    images.front = images.back = null;
    const el = form.elements;
    form.querySelector('h3').textContent = `Editando: ${c.name}`;
    el.frontFile.value = el.backFile.value = '';
    el.name.value = c.name;
    if (!RARITIES.includes(c.rarity)) el.rarity.append(h('option', {}, c.rarity));
    el.rarity.value = c.rarity;
    el.codePosition.value = c.codePosition;
    el.ticketEligible.checked = c.ticketEligible;
    el.consentNote.value = c.consentNote;
    el.consent.checked = false;
    for (const r of packRows) {
      const found = c.packs.find((x) => x.packId === r.p.id);
      r.on.checked = Boolean(found);
      r.weight.value = found ? found.weight : 10;
    }
    updateChances();
    paint();
    form.scrollIntoView({ behavior: 'smooth' });
  };
  paint();
  return h('div', {}, h('div', { class: 'two' }, form, preview),
    h('h2', {}, `Catálogo (${list.length})`),
    table(['Frente', 'Nombre', 'Rareza', 'Sobres (peso)', 'Tiquete', ''], list.map((c) => [
      h('img', { src: c.front, alt: '', class: 'thumb' }), c.name, c.rarity,
      c.packs.map((p) => `${p.packId} (${p.weight})`).join(', '), c.ticketEligible ? 'sí' : 'no',
      h('span', {}, h('button', { class: 'btn small', type: 'button', onclick: () => edit(c) }, 'Editar'),
        h('button', { class: 'btn ghost small', type: 'button', onclick: action(async () => {
          if (!confirm(`¿Retirar “${c.name}” de los sobres? Quienes la tienen la conservan.`)) return;
          await del(`/api/admin/cards/${c.id}`);
          await redraw();
        }) }, 'Retirar'))]), 'El catálogo está vacío. Sube tu primera carta arriba.'));
}

async function packs(redraw) {
  const { packs: list, settings } = await api('/api/admin/catalog');
  const numberField = (label, name, value, extra = {}) => field(label, { name, type: 'number', value: String(value), required: true, ...extra });
  const general = h('form', {
    class: 'panel',
    onsubmit: action(async () => {
      const el = general.elements;
      await put('/api/admin/settings', {
        free_product_share: el.share.value, unusual_threshold: el.threshold.value, free_packs_roll_ticket: el.roll.checked ? 1 : 0,
      });
      toast('Ajustes guardados.');
    }),
  }, h('h3', {}, 'Ajustes generales'),
    numberField('% de tiquetes que son “producto gratis” (el resto: edición)', 'share', settings.free_product_share, { min: 0, max: 100 }),
    numberField('Alertar si un usuario compra más de estas cartas en un día', 'threshold', settings.unusual_threshold, { min: 1 }),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'roll', checked: settings.free_packs_roll_ticket === 1 }), 'Los sobres canjeados también pueden traer Tiquete Dorado'),
    h('button', { class: 'btn', type: 'submit' }, 'Guardar'));
  return h('div', {}, h('div', { class: 'grid wide' }, list.map((p) => {
    let cover;
    const form = h('form', {
      class: 'panel',
      onsubmit: action(async () => {
        const el = form.elements;
        await put(`/api/admin/packs/${p.id}`, {
          price_cop: el.price_cop.value, card_count: el.card_count.value, ticket_prob: el.ticket_prob.value,
          free_cap_cop: el.free_cap_cop.value, active: el.active.checked, coverData: cover,
        });
        toast(`Sobre ${p.name} actualizado.`);
        await redraw();
      }),
    }, h('h3', {}, p.name), p.unavailable ? h('p', { class: 'badge' }, `No se vende: ${p.unavailable}`) : null,
      numberField('Precio (COP)', 'price_cop', p.price_cop, { min: 1500 }),
      numberField('Cartas por sobre', 'card_count', p.card_count, { min: 1, max: 60 }),
      numberField('Probabilidad de Tiquete Dorado (%)', 'ticket_prob', p.ticket_prob, { min: 0, max: 100, step: 'any' }),
      numberField('Tope del tiquete de producto gratis (COP)', 'free_cap_cop', p.free_cap_cop, { min: 0 }),
      h('label', { class: 'field' }, h('span', {}, 'Portada del sobre (opcional)'), h('input', { type: 'file', accept: 'image/png,image/jpeg', onchange: async (e) => {
        try { cover = await readFile(e.target.files[0]); } catch (err) { e.target.value = ''; toast(err.message, true); }
      } })),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'active', checked: p.active === 1 }), 'A la venta'),
      h('button', { class: 'btn', type: 'submit' }, 'Guardar'));
    return form;
  })), general);
}
