#!/usr/bin/env bash
# Envia os instaladores da versão atual para o servidor, numa pasta privada (fora de public_html).
#   apps/site/publish-installers.sh
set -euo pipefail
cd "$(dirname "$0")/../desktop/release"
HOST=${BEAMLY_HOST:-beamly@162.240.163.208}
PORT=${BEAMLY_PORT_SSH:-22022}
VERSION=$(node -p "require('../package.json').version")
FILES=()
for f in "Beamly-$VERSION-arm64.dmg" "Beamly-$VERSION-x64.exe"; do
  [[ -f $f ]] && FILES+=("$f") || echo "em falta, não vai: $f"
done
[[ ${#FILES[@]} -gt 0 ]] || { echo "nada para enviar"; exit 1; }
ssh -p "$PORT" -o BatchMode=yes "$HOST" 'mkdir -p ~/beamly-downloads && chmod 750 ~/beamly-downloads'
for f in "${FILES[@]}"; do
  # envia com outro nome e só depois troca, para ninguém descarregar um ficheiro a meio
  scp -P "$PORT" -o BatchMode=yes "$f" "$HOST:beamly-downloads/.$f.parte"
  sum=$(shasum -a 256 "$f" | cut -d' ' -f1)
  ssh -p "$PORT" -o BatchMode=yes "$HOST" "echo $sum > ~/beamly-downloads/$f.sha256"
  ssh -p "$PORT" -o BatchMode=yes "$HOST" "mv ~/beamly-downloads/.$f.parte ~/beamly-downloads/$f && ls -l ~/beamly-downloads/$f"
done
