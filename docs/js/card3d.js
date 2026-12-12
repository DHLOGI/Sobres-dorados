// Carta y sobre 3D con CSS. La orientación usa SOLO rotateX y rotateY:
// no existe rotateZ en ningún punto, así que nunca giran como manecilla de reloj.
// El elemento no se traslada al arrastrar: permanece centrado en su escenario.
import { h } from './dom.js';

const MAX_X = 35; // inclinación vertical máxima (grados)

/** Orden fijo rotateX(rx) rotateY(ry): el eje vertical del objeto queda siempre vertical en pantalla. */
export const orientation = (rx, ry) => `rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;

function tiltable(stage, body, { startX = 0, startY = 0, onTap } = {}) {
  let rx = startX, ry = startY, drag = null;
  const paint = () => {
    body.style.transform = orientation(rx, ry);
    const rad = (ry * Math.PI) / 180;
    // Reflejo: se desplaza y cambia de intensidad según el ángulo respecto a la luz.
    stage.style.setProperty('--gx', `${50 + Math.sin(rad) * 90}%`);
    stage.style.setProperty('--gy', `${40 + rx * 1.6}%`);
    stage.style.setProperty('--shade', (Math.abs(Math.sin(rad)) * 0.35).toFixed(3));
  };
  stage.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, moved: 0 };
    stage.setPointerCapture(e.pointerId);
    body.classList.add('dragging');
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag = { x: e.clientX, y: e.clientY, moved: drag.moved + Math.abs(dx) + Math.abs(dy) };
    ry += dx * 0.6;
    rx = Math.max(-MAX_X, Math.min(MAX_X, rx - dy * 0.4));
    paint();
  });
  const release = (e) => {
    if (!drag) return;
    const tap = drag.moved < 6 && e.type === 'pointerup';
    drag = null;
    body.classList.remove('dragging');
    if (tap && onTap) onTap();
  };
  stage.addEventListener('pointerup', release);
  stage.addEventListener('pointercancel', release);
  stage.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: [0, -15], ArrowRight: [0, 15], ArrowUp: [8, 0], ArrowDown: [-8, 0] }[e.key];
    if (!step) return;
    e.preventDefault();
    rx = Math.max(-MAX_X, Math.min(MAX_X, rx + step[0]));
    ry += step[1];
    paint();
  });
  paint();
  return {
    flip() { ry = Math.round(ry / 180) * 180 + 180; rx = 0; paint(); },
    reset() { rx = startX; ry = startY; paint(); },
  };
}

/** Reverso con el código de serie dibujado automáticamente encima de la imagen. */
export const backFace = (back, code, position) => [
  h('img', { src: back, alt: 'Reverso de la carta', draggable: 'false' }),
  h('span', { class: 'serial', style: { top: `${position}%` } }, code),
];

export function card3d({ front, back, code, codePosition = 84, name = '', startBack = false }) {
  const body = h('div', { class: 'card3d' },
    Array.from({ length: 7 }, (_, i) => h('div', { class: 'slice', style: { transform: `translateZ(${i - 3}px)` } })),
    h('div', { class: 'face front' }, h('img', { src: front, alt: name, draggable: 'false' }), h('i', { class: 'glare' })),
    h('div', { class: 'face back' }, backFace(back, code, codePosition), h('i', { class: 'glare' })));
  const stage = h('div', { class: 'stage', tabindex: '0', role: 'img', 'aria-label': `Carta ${name}. Arrastra o usa las flechas para inclinarla.` }, body);
  const ctl = tiltable(stage, body, { startY: startBack ? 180 : 0 });
  return h('div', { class: 'card-wrap' }, stage,
    h('button', { class: 'btn ghost small', type: 'button', onclick: () => ctl.flip() }, 'Voltear'));
}

/** Sobre con volumen: capas apiladas, más pequeñas hacia las caras, forman una bolsa abombada. */
export function pack3d(pack, { onTap, small = false } = {}) {
  const DEPTH = 16;
  const slices = Array.from({ length: DEPTH * 2 - 1 }, (_, i) => {
    const z = i - DEPTH + 1;
    const k = Math.sqrt(1 - (z / DEPTH) ** 2);
    return h('div', { class: 'slice', style: { transform: `translateZ(${z}px) scale(${0.9 + 0.1 * k}, ${0.97 + 0.03 * k})` } });
  });
  const face = (side) => h('div', { class: `face ${side}` },
    pack.cover ? h('img', { src: pack.cover, alt: '', draggable: 'false' }) : null,
    h('div', { class: 'pack-label' }, h('small', {}, 'SOBRE'), h('strong', {}, pack.name), h('small', {}, `${pack.cards} cartas`)),
    h('i', { class: 'glare' }));
  const body = h('div', { class: 'pack3d' },
    h('div', { class: 'pack-main' }, slices, face('front'), face('back')),
    h('div', { class: 'crimp top' }, h('b'), h('b')),
    h('div', { class: 'crimp bottom' }, h('b'), h('b')));
  const stage = h('div', {
    class: `stage pack-stage${small ? ' small' : ''}`, tabindex: '0', role: onTap ? 'button' : 'img',
    'aria-label': `Sobre ${pack.name}`, style: { '--c': pack.color },
    onkeydown: (e) => { if (onTap && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onTap(); } },
  }, body);
  tiltable(stage, body, { startY: -22, startX: 6, onTap });
  return stage;
}
