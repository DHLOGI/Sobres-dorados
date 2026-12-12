// Versión estática para GitHub Pages: sin servidor, sin cuentas y sin pagos.
// Las cartas son de muestra (formas y texto), no representan a ninguna persona.
import { h } from './dom.js';
import { card3d, pack3d } from './card3d.js';
import { landing } from './views/landing.js';

// Valores base de ejemplo; en la aplicación real se configuran desde el admin.
const PACKS = [
  ['bronce', 'Bronce', 3000, 15, 4, 5000, '#b87333'],
  ['plata', 'Plata', 6000, 12, 10, 5000, '#9aa7b4'],
  ['epico', 'Épico', 10000, 10, 18, 10000, '#8b5cf6'],
  ['oro', 'Oro', 15000, 6, 28, 10000, '#d4a017'],
  ['galaxia', 'Galaxia', 25000, 3, 45, 15000, '#2563eb'],
].map(([id, name, price, cards, ticketProb, freeCap, color]) => ({ id, name, price, cards, ticketProb, freeCap, color }));

export const state = { user: null, config: { demo: true, siteName: 'Sobres Dorados', freeProductShare: 70, packs: PACKS } };

const art = (title, color) => `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="700"><rect width="500" height="700" fill="${color}"/>` +
  '<rect x="28" y="28" width="444" height="644" rx="18" fill="none" stroke="#fff" stroke-width="10"/>' +
  `<circle cx="250" cy="290" r="120" fill="#ffffff22"/><text x="250" y="305" fill="#fff" font-family="sans-serif" font-size="44" font-weight="bold" text-anchor="middle">${title}</text></svg>`)}`;

function demo() {
  const root = h('div', { class: 'opening' });
  const showPack = (pack) => {
    const open = () => {
      if (stage.classList.contains('tearing')) return;
      stage.classList.add('tearing');
      setTimeout(showCard, 1300);
    };
    const showCard = () => root.replaceChildren(h('h1', {}, 'Carta de muestra'),
      h('p', { class: 'muted' }, 'Arrástrala con el mouse o el dedo. El código es solo un ejemplo del formato.'),
      h('div', { class: 'reveal' }, card3d({ front: art('MUESTRA', pack.color), back: art('REVERSO', '#24262f'), code: 'COD-XX-XX00X0XX0X0000', name: 'de muestra' })),
      h('button', { class: 'btn', type: 'button', onclick: () => showPack(pack) }, 'Otra vez'));
    const stage = pack3d(pack, { onTap: open });
    root.replaceChildren(h('h1', {}, `Sobre ${pack.name}`),
      h('div', { class: 'tabs center' }, PACKS.map((p) => h('button', { class: `btn small${p === pack ? '' : ' ghost'}`, type: 'button', onclick: () => showPack(p) }, p.name))),
      stage, h('button', { class: 'btn big', type: 'button', onclick: open }, 'Abrir sobre'));
  };
  showPack(PACKS[4]);
  return root;
}

const render = () => {
  document.getElementById('view').replaceChildren(location.hash === '#/demo' ? demo() : landing());
  scrollTo(0, 0);
};
addEventListener('hashchange', render);
render();
