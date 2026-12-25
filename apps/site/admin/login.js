'use strict';
const cfg = window.BEAMLY_SUPABASE || {};
const msg = document.getElementById('msg');
const entrar = document.getElementById('entrar');
const nova = document.getElementById('nova');
const say = (text, ok = false) => { msg.textContent = text; msg.className = ok ? 'ok' : 'erro'; };

if (!cfg.url || !cfg.publishableKey) {
  say('O Supabase ainda não está configurado (supabase/config.public.json).');
  entrar.querySelector('button[type=submit]').disabled = true;
} else {
  const sb = window.supabase.createClient(cfg.url, cfg.publishableKey);
  const recovering = location.hash.includes('type=recovery');
  const open = () => location.replace('admin/');
  const showNew = () => { entrar.hidden = true; nova.hidden = false; };
  if (recovering) showNew();
  sb.auth.onAuthStateChange((event) => { if (event === 'PASSWORD_RECOVERY') showNew(); });
  sb.auth.getSession().then(({ data }) => { if (data.session && !recovering && nova.hidden) open(); });

  entrar.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = entrar.querySelector('button[type=submit]');
    button.disabled = true;
    say('');
    const { error } = await sb.auth.signInWithPassword({ email: entrar.email.value.trim(), password: entrar.password.value });
    button.disabled = false;
    if (error) return say(error.status === 400 ? 'Email ou palavra-passe incorretos.' : 'Não foi possível entrar. Tente novamente.');
    open();
  });
  document.getElementById('esqueci').addEventListener('click', async () => {
    const email = entrar.email.value.trim();
    if (!email) return say('Escreva primeiro o seu email.');
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    say(error ? 'Não foi possível enviar agora.' : 'Se o email existir, receberá uma ligação para escolher nova palavra-passe.', !error);
  });
  nova.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { error } = await sb.auth.updateUser({ password: nova.password.value });
    if (error) return say('Não foi possível guardar. Peça uma nova ligação.');
    open();
  });
}
