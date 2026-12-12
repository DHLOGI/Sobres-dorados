import { h, field, action, toast } from '../dom.js';
import { post } from '../api.js';
import { state, refresh } from '../app.js';

export function authView() {
  let register = false;
  const box = h('div', { class: 'auth panel' });
  const done = async () => { await refresh(); location.hash = state.user.role === 'admin' ? '#/admin' : '#/tienda'; };

  function draw() {
    const form = h('form', {
      onsubmit: action(async () => {
        await post(register ? '/api/register' : '/api/login', Object.fromEntries(new FormData(form)));
        await done();
      }),
    },
      register ? field('Nombre', { name: 'name', required: true, minlength: 2, autocomplete: 'name' }) : null,
      field('Correo', { name: 'email', type: 'email', required: true, autocomplete: 'email' }),
      field('Contraseña', { name: 'password', type: 'password', required: true, minlength: 8, autocomplete: register ? 'new-password' : 'current-password' }),
      h('button', { class: 'btn big', type: 'submit' }, register ? 'Crear cuenta' : 'Entrar'));
    const google = h('div', { class: 'google' });
    box.replaceChildren(h('h1', {}, register ? 'Crea tu cuenta' : 'Inicia sesión'), google, form,
      h('button', { class: 'link', type: 'button', onclick: () => { register = !register; draw(); } },
        register ? '¿Ya tienes cuenta? Inicia sesión' : '¿No tienes cuenta? Regístrate'));
    mountGoogle(google);
  }

  function mountGoogle(target) {
    const id = state.config.googleClientId;
    if (!id) return target.append(h('p', { class: 'muted' }, 'El acceso con Google se activa al configurar GOOGLE_CLIENT_ID.'));
    const render = () => {
      window.google.accounts.id.initialize({
        client_id: id,
        callback: async ({ credential }) => {
          try { await post('/api/google', { credential }); await done(); } catch (e) { toast(e.message, true); }
        },
      });
      window.google.accounts.id.renderButton(target, { theme: 'filled_black', size: 'large', text: 'continue_with', locale: 'es' });
    };
    if (window.google?.accounts) render();
    else document.head.append(h('script', { src: 'https://accounts.google.com/gsi/client', async: true, onload: render }));
  }
  draw();
  return box;
}
