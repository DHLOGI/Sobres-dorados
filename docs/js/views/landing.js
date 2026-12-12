import { h, money } from '../dom.js';
import { pack3d } from '../card3d.js';
import { state } from '../app.js';

export function packTile(p, cta, onClick) {
  return h('article', { class: 'tile', style: { '--c': p.color } },
    pack3d(p, { small: true }),
    h('h3', {}, p.name),
    h('p', { class: 'muted' }, `${p.cards} cartas · Tiquete Dorado ${p.ticketProb}%`),
    h('div', { class: 'tile-foot' }, h('strong', {}, money(p.price)),
      h('button', { class: 'btn small', type: 'button', onclick: onClick, disabled: Boolean(p.unavailable) && Boolean(state.user), title: p.unavailable || '' },
        p.unavailable && state.user ? 'Pronto' : cta)));
}

export function landing() {
  const demo = state.config.demo;
  const go = () => (location.hash = demo ? '#/demo' : state.user ? '#/tienda' : '#/entrar');
  const packs = state.config.packs;
  const step = (n, t, d) => h('li', {}, h('b', {}, n), h('h3', {}, t), h('p', {}, d));
  return h('div', {},
    h('header', { class: 'hero' },
      h('p', { class: 'eyebrow' }, 'Cartas coleccionables de personas reales'),
      h('h1', {}, 'Abre el sobre. Inclina la carta. Imprímela.'),
      h('p', {}, 'Colecciona figuras reales y perfiles de la vida cotidiana. Cada carta que sale de un sobre lleva en el reverso un código de serie que solo existe una vez y queda a tu nombre.'),
      h('button', { class: 'btn big', type: 'button', onclick: go }, demo ? 'Probar un sobre de muestra' : state.user ? 'Ir a la tienda' : 'Crear cuenta o iniciar sesión')),
    h('section', {}, h('h2', {}, 'Elige tu colección'),
      h('div', { class: 'carousel' }, packs.map((p) => packTile(p, demo ? 'Probar' : 'Quiero este', go)))),
    h('section', {}, h('h2', {}, 'Cómo funciona'),
      h('ol', { class: 'steps' },
        step('1', 'Crea tu cuenta', 'Con Google o con correo y contraseña. Puedes comprar de inmediato.'),
        step('2', 'Paga en línea', 'Al aprobarse el pago, tu sobre y sus cartas se generan solos.'),
        step('3', 'Ábrelo en 3D', 'Rompe el sobre, mueve cada carta y revisa su reverso.'),
        step('4', 'Imprime', 'Cartas de 63 × 88 mm, frente y reverso, con su código.'))),
    h('section', { class: 'golden' }, h('h2', {}, '✦ Tiquetes Dorados'),
      h('p', {}, 'Algunas cartas traen un beneficio extra ligado a su código de serie. Es un beneficio dentro de este catálogo: no se entrega ni se cambia por dinero, y como máximo sale uno por sobre.'),
      h('div', { class: 'two' },
        h('div', { class: 'panel' }, h('h3', {}, 'Producto gratis'), h('p', {}, 'Eliges sin costo un sobre del catálogo, hasta el tope que indica tu tiquete.')),
        h('div', { class: 'panel' }, h('h3', {}, 'Edición o solicitud personalizada'), h('p', {}, 'Acuerdas con el administrador cambios de color, números, imagen o detalles de un producto.'))),
      h('h3', {}, 'Probabilidades publicadas'),
      h('div', { class: 'scroll' }, h('table', {},
        h('thead', {}, h('tr', {}, ['Sobre', 'Precio', 'Cartas', 'Prob. de Tiquete Dorado', 'Tope si es producto gratis'].map((t) => h('th', {}, t)))),
        h('tbody', {}, packs.map((p) => h('tr', {}, [p.name, money(p.price), p.cards, `${p.ticketProb}%`, money(p.freeCap)].map((v) => h('td', {}, v))))))),
      h('p', { class: 'muted' }, `La probabilidad es por sobre comprado. Cuando sale un tiquete, es de producto gratis en el ${state.config.freeProductShare}% de los casos y de edición o solicitud en el resto. La mayoría de los sobres de menor precio no traen tiquete.`)),
    h('footer', { class: 'muted' }, `${state.config.siteName} · Precios en pesos colombianos (COP).`));
}
