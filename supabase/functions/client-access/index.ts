// Convites, novas ligações de acesso e remoção de clientes. Só para administradores.
// A chave secreta existe apenas aqui, no Supabase; nunca vai para o site nem para a app.
import { createClient } from 'npm:@supabase/supabase-js@2.121.0';

const SITE = Deno.env.get('SITE_URL') ?? 'https://beamly.live';
const ORIGINS = [SITE, 'http://localhost:8765', 'http://127.0.0.1:8765'];

Deno.serve(async (req) => {
  const origin = req.headers.get('origin') ?? '';
  const headers = {
    'access-control-allow-origin': ORIGINS.includes(origin) ? origin : SITE,
    'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
    'access-control-allow-methods': 'POST, OPTIONS',
    vary: 'origin',
  };
  const reply = (status: number, body: unknown) => Response.json(body, { status, headers });
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return reply(405, { error: 'method' });

  const url = Deno.env.get('SUPABASE_URL')!;
  const options = { auth: { persistSession: false, autoRefreshToken: false } };
  // 1) quem chama tem de ser administrador (verificado com o token da própria pessoa, sob RLS)
  const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    ...options, global: { headers: { authorization: req.headers.get('authorization') ?? '' } },
  });
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer /i, '');
  const { data: who } = await caller.auth.getUser(token);
  if (!who.user) return reply(401, { error: 'unauthorized' });
  const { data: isAdmin } = await caller.from('admins').select('user_id').eq('user_id', who.user.id).maybeSingle();
  if (!isAdmin) return reply(403, { error: 'forbidden' });

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, options);
  const body = await req.json().catch(() => ({}));
  const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
  const access = (hash: string, type: string) => `${SITE}/entrar.html#acesso=${encodeURIComponent(hash)}&tipo=${type}`;

  if (body.action === 'invite') {
    const email = text(body.email, 120).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400, { error: 'email' });
    const { data, error } = await admin.auth.admin.generateLink({ type: 'invite', email });
    if (error) return reply(error.code === 'email_exists' ? 409 : 500, { error: error.code ?? 'invite' });
    const { error: insert } = await admin.from('clients').insert({
      user_id: data.user.id, email, church_name: text(body.churchName, 120), contact_name: text(body.contactName, 80),
    });
    if (insert) {
      await admin.auth.admin.deleteUser(data.user.id); // não deixa uma conta sem cliente
      return reply(500, { error: 'insert' });
    }
    return reply(200, { link: access(data.properties.hashed_token, 'invite') });
  }

  // as outras ações só mexem em contas que são clientes, nunca em administradores
  const { data: client } = await admin.from('clients').select('user_id, email').eq('user_id', text(body.userId, 40)).maybeSingle();
  if (!client) return reply(404, { error: 'not_found' });
  const { data: target } = await admin.from('admins').select('user_id').eq('user_id', client.user_id).maybeSingle();
  if (target) return reply(403, { error: 'is_admin' });

  if (body.action === 'link') {
    const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email: client.email });
    if (error) return reply(500, { error: 'link' });
    return reply(200, { link: access(data.properties.hashed_token, 'recovery') });
  }
  if (body.action === 'remove') {
    const { error } = await admin.auth.admin.deleteUser(client.user_id);
    return error ? reply(500, { error: 'remove' }) : reply(200, { ok: true });
  }
  return reply(400, { error: 'action' });
});
