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
  // convite ou nova ligação criados no painel: #acesso=<código>&tipo=invite|recovery
  const link = new URLSearchParams(location.hash.slice(1));
  let code = link.get('acesso');
  const recovering = link.get('type') === 'recovery' || Boolean(code);
  // administradores vão para o painel; os restantes para a área de cliente
  const open = async () => {
    const { data } = await sb.auth.getSession();
    if (!data.session) return;
    const { data: admin } = await sb.from('admins').select('user_id').eq('user_id', data.session.user.id).maybeSingle();
    location.replace(admin ? 'admin/' : 'cliente/');
  };
  const showNew = () => { entrar.hidden = true; nova.hidden = false; };
  const showAccount = (email) => { document.getElementById('sub').textContent = `Conta: ${email}. Se não for a sua, feche esta página.`; };
  if (recovering) showNew();
  if (code) {
    history.replaceState(null, '', location.pathname); // o código não fica no endereço nem no histórico
    document.getElementById('titulo').textContent = 'Defina a sua palavra-passe';
    document.getElementById('sub').textContent = 'É a que vai usar para entrar e descarregar o Beamly.';
  }
  sb.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') showNew();
    if (session && !nova.hidden) showAccount(session.user.email);
  });
  sb.auth.getSession().then(({ data }) => {
    if (data.session && recovering && !code) showAccount(data.session.user.email);
    if (data.session && !recovering && nova.hidden) void open();
  });

  entrar.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = entrar.querySelector('button[type=submit]');
    button.disabled = true;
    say('');
    const { error } = await sb.auth.signInWithPassword({ email: entrar.email.value.trim(), password: entrar.password.value });
    button.disabled = false;
    if (error) return say(error.status === 400 ? 'Email ou palavra-passe incorretos.' : 'Não foi possível entrar. Tente novamente.');
    await open();
  });
  document.getElementById('esqueci').addEventListener('click', async () => {
    const email = entrar.email.value.trim();
    if (!email) return say('Escreva primeiro o seu email.');
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    say(error ? 'Não foi possível enviar agora.' : 'Se não receber um email em alguns minutos, peça uma nova ligação em ola@beamly.live.', !error);
  });
  nova.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = nova.querySelector('button');
    button.disabled = true;
    say('');
    // o código só é gasto quando a pessoa carrega em Guardar (leitores de email não o consomem)
    if (code) {
      const { data, error } = await sb.auth.verifyOtp({ token_hash: code, type: link.get('tipo') === 'recovery' ? 'recovery' : 'invite' });
      if (error) { button.disabled = false; return say('Esta ligação já não é válida. Peça uma nova em ola@beamly.live.'); }
      code = null;
      // primeiro confirma-se a conta: uma ligação enviada por outra pessoa poria a palavra-passe na conta dela
      showAccount(data.user.email);
      button.disabled = false;
      button.textContent = 'Confirmar e guardar';
      return say(`Vai definir a palavra-passe de ${data.user.email}. Confirme que é o seu email e carregue de novo.`, true);
    }
    const { error } = await sb.auth.updateUser({ password: nova.password.value });
    button.disabled = false;
    if (error) return say('Não foi possível guardar. Experimente outra palavra-passe.');
    await open();
  });
}
