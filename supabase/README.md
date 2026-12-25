# Ligar o painel ao Supabase

1. Crie um projeto em supabase.com (região na União Europeia).
2. Em **SQL Editor**, cole e execute `migrations/20261225000000_painel_instalacoes.sql` (uma vez).
3. Em **Authentication → Sign In / Providers**, desligue **Allow new users to sign up**.
4. Em **Authentication → Users → Add user**, crie a sua conta, com uma palavra-passe longa e "Auto Confirm User".
5. No **SQL Editor**, torne essa conta administradora (troque o email):
   ```sql
   insert into public.admins (user_id) select id from auth.users where email = 'o-seu-email@exemplo.pt';
   ```
6. Em **Authentication → URL Configuration**: Site URL `https://beamly.live` e, em Redirect URLs, `https://beamly.live/entrar.html`.
7. Copie o **Project URL** e a chave **publishable** (`sb_publishable_…`) para `config.public.json`. Nunca use a chave `secret`/`service_role`: este ficheiro vai dentro do site e da app.
8. Publique o site (`apps/site/deploy.sh`) e gere uma versão nova da app. Instalações antigas não enviam nada.

Ver o painel sem Supabase: `cd apps/site && python3 build.py && python3 -m http.server 8765` e abrir `http://localhost:8765/admin/?demo`.

## O que é guardado
Ver a política de privacidade do site. As apps só podem chamar `report_status` e `forget_installation`; ler os dados exige uma conta que esteja em `public.admins`.

## Limites
- A chave publicável é pública: alguém pode registar instalações falsas. Há um limite de 30 registos novos por hora e pode apagá-las no painel.
- "Ligada agora" significa que houve um envio nos últimos 15 minutos (a app envia de 10 em 10).
