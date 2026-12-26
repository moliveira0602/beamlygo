#!/usr/bin/env bash
# Publica o site em beamly.live (VPS com cPanel, conta "beamly").
#   apps/site/deploy.sh            gera, envia e verifica
#   apps/site/deploy.sh --ensaio   só mostra o que seria enviado, sem ligar ao servidor
set -euo pipefail
cd "$(dirname "$0")"
HOST=${BEAMLY_HOST:-beamly@162.240.163.208}
PORT=${BEAMLY_PORT_SSH:-22022}
FILES=(index.html privacidade.html contacto.php styles.css main.js favicon.ico robots.txt sitemap.xml .htaccess assets entrar.html admin cliente download.php ativacao.php supabase.php)

python3 build.py
export COPYFILE_DISABLE=1  # sem os ficheiros "._" do macOS
if [[ ${1:-} == --ensaio ]]; then
  tar -cf - --exclude=.DS_Store "${FILES[@]}" | tar -tf -
  exit 0
fi
# Envia para public_html, guardando antes uma cópia do que lá estiver.
tar --no-xattrs --no-mac-metadata -czf - --exclude=.DS_Store "${FILES[@]}" | ssh -p "$PORT" -o BatchMode=yes "$HOST" '
  set -e
  mkdir -p ~/backups ~/public_html
  tar -czf ~/backups/site-$(date +%Y%m%d-%H%M%S).tar.gz -C ~/public_html .
  # o cPanel escreve blocos próprios no .htaccess (PHP): ficam, a seguir às nossas regras
  keep=$(mktemp)
  sed -n "/^# BEGIN cPanel-generated/,/^# END cPanel-generated/p" ~/public_html/.htaccess > "$keep" 2>/dev/null || true
  tar -xzf - -C ~/public_html
  if [ -s "$keep" ]; then { echo; cat "$keep"; } >> ~/public_html/.htaccess; fi
  rm -f "$keep"
  chmod -R u=rwX,go=rX ~/public_html/assets ~/public_html/admin ~/public_html/cliente
  chmod 644 ~/public_html/{download.php,ativacao.php,supabase.php,index.html,privacidade.html,entrar.html,contacto.php,styles.css,main.js,favicon.ico,robots.txt,sitemap.xml,.htaccess}'
curl -fsS -o /dev/null -w "https://beamly.live respondeu %{http_code}\n" https://beamly.live/
