// Ayudas de DOM. Todo texto entra como nodo de texto (nunca innerHTML): sin XSS.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
export const money = (n) => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(n);
export const when = (iso) => new Date(iso).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'medium', timeStyle: 'short' });
let timer;
export function toast(message, isError = false) {
  const t = document.getElementById('toast');
  t.textContent = message;
  t.className = isError ? 'show error' : 'show';
  clearTimeout(timer);
  timer = setTimeout(() => (t.className = ''), 4500);
}
/** Ejecuta una acción asíncrona mostrando el error y bloqueando el botón. */
export const action = (fn) => async (event) => {
  event.preventDefault();
  const btn = event.submitter || event.currentTarget;
  btn.disabled = true;
  try { await fn(event); } catch (e) { toast(e.message, true); } finally { btn.disabled = false; }
};
export const field = (label, attrs) => h('label', { class: 'field' }, h('span', {}, label),
  h(attrs.multiline ? 'textarea' : 'input', { ...attrs, multiline: null }));
