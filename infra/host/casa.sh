# shellcheck shell=bash
# Funções da casa (Home Assistant), usadas pelo instalador e pelo comando "astro".
# Só se instala quando o dono a liga, porque ocupa cerca de 3 GB de disco.

CASA_DADOS=/var/lib/astro-casa
CASA_ENV=/etc/astro/casa.env          # o acesso do ASTRO, que só usa os aparelhos
CASA_ADMIN=/etc/astro/casa-admin.env  # o acesso que liga contas, que o Gateway não recebe

casa_ligada() { [[ -s $CASA_ENV && -s $CASA_ADMIN ]]; }

# Este endereço não pede acesso, e só responde quando já dá para criar os acessos do ASTRO.
casa_responde() { curl -fsS -m 5 -o /dev/null http://127.0.0.1:8123/api/onboarding 2>/dev/null; }

casa_esperar() {
  local i
  for ((i = 0; i < 90; i++)); do casa_responde && return 0; sleep 1; done
  echo "O Home Assistant não respondeu. As últimas mensagens:" >&2
  journalctl -u astro-casa -n 20 --no-pager >&2
  return 1
}

# Corre o comando da casa sem privilégios. O acesso vai no ambiente, nunca nos argumentos.
casa_cli() (
  # shellcheck source=/dev/null
  if [[ -s $CASA_ADMIN ]]; then set -a; . "$CASA_ADMIN"; set +a; fi
  cd /
  exec setpriv --reuid=astro-casa --regid=astro-casa --clear-groups --no-new-privs \
    /opt/astro/node/bin/node /opt/astro/packages/openclaw-home/dist/cli.js "$@"
)

# Instala ou atualiza o Home Assistant e deixa-o a funcionar. Pode correr-se as vezes que for preciso.
casa_instalar() {
  local livre novo
  # shellcheck source=/dev/null
  . /opt/astro/host/versoes.env
  command -v podman slirp4netns qrencode >/dev/null || {
    apt_get update -q && apt_get -qy install --no-install-recommends podman slirp4netns qrencode
  } || return 1
  if ! podman image exists "$CASA_IMAGEM"; then
    livre=$(df --output=avail -BG /var/lib | tail -1 | tr -dc 0-9)
    ((livre >= 8)) || { echo "Só há $livre GB livres no disco e são precisos 8." >&2; return 1; }
    echo "A descarregar o Home Assistant (cerca de 700 MB). Demora alguns minutos."
    podman pull -q "$CASA_IMAGEM" >/dev/null || return 1
  fi
  getent passwd astro-casa >/dev/null || useradd --system --user-group --no-create-home --home-dir "$CASA_DADOS" --shell /usr/sbin/nologin astro-casa
  install -d -m 700 -o astro-casa -g astro-casa "$CASA_DADOS"
  install -m 640 -g astro-casa /opt/astro/host/sistema/casa.yaml "$CASA_DADOS/configuration.yaml"
  printf 'CASA_IMAGEM=%s\nCASA_UID=%s\nCASA_GID=%s\n' "$CASA_IMAGEM" "$(id -u astro-casa)" "$(id -g astro-casa)" >/etc/astro/casa-servico.env
  systemctl enable --quiet astro-casa
  systemctl restart astro-casa && casa_esperar || return 1
  # As imagens de versões anteriores já não servem.
  podman image prune -af >/dev/null 2>&1 || true
  if ! casa_ligada; then
    novo=$(casa_cli preparar) || return 1
    (umask 077
      grep '^ASTRO_HOME_ADMIN=' <<<"$novo" >"$CASA_ADMIN" && grep '^ASTRO_HOME_TOKEN=' <<<"$novo" >"$CASA_ENV") || return 1
  fi
  # O serviço que deixa o ASTRO sincronizar e ligar contas. Parado, volta com o código e o acesso novos.
  systemctl stop astro-casa-contas.socket astro-casa-contas.service
  systemctl enable --quiet --now astro-casa-contas.socket
}

# Para a casa e deixa-a parada, mesmo que a VM reinicie. As contas ficam ligadas.
casa_parar() {
  systemctl disable --quiet --now astro-casa-contas.socket astro-casa && systemctl stop astro-casa-contas.service
}

# Tira tudo da VM. As contas têm de ser desligadas antes, com o serviço a trabalhar.
casa_remover() {
  systemctl disable --quiet --now astro-casa-contas.socket astro-casa 2>/dev/null || true
  systemctl stop astro-casa-contas.service 2>/dev/null || true
  rm -rf "$CASA_DADOS" "$CASA_ENV" "$CASA_ADMIN" /etc/astro/casa-servico.env
  if command -v podman >/dev/null; then podman image prune -af >/dev/null 2>&1 || true; fi
}

casa_guardar() { # casa_guardar PASTA
  install -d -m 700 "$1"
  install -m 600 "$CASA_ENV" "$CASA_ADMIN" "$1/" && cp -r "$CASA_DADOS/.storage" "$1/storage"
}

casa_repor() { # casa_repor PASTA
  systemctl stop astro-casa 2>/dev/null || true
  install -d -m 700 "$CASA_DADOS"
  rm -rf "$CASA_DADOS/.storage"
  cp -r "$1/storage" "$CASA_DADOS/.storage" && install -m 600 "$1/casa.env" "$1/casa-admin.env" /etc/astro/ || return 1
  getent passwd astro-casa >/dev/null || useradd --system --user-group --no-create-home --home-dir "$CASA_DADOS" --shell /usr/sbin/nologin astro-casa
  chown -R astro-casa:astro-casa "$CASA_DADOS"
  casa_instalar
}
