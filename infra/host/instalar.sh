#!/usr/bin/env bash
# Instala ou atualiza o ASTRO numa VM Ubuntu 24.04. Pode correr-se as vezes que for preciso.
# Uso: sudo ./instalar.sh
set -euo pipefail

PACOTE=$(cd "$(dirname "$(readlink -f "$0")")/../.." && pwd)
ORIGEM=$PACOTE/infra/host
ADMIN=${SUDO_USER:-ubuntu}
CFG=/etc/astro
DADOS=/var/lib/astro
# Uma atualização que falhou está a voltar a esta versão: o que é de fora ainda cá está. Ir outra vez à rede
# só servia para a volta falhar também, com o ASTRO parado.
VOLTAR=${ASTRO_VOLTAR:-}
umask 022
export DEBIAN_FRONTEND=noninteractive

passo() { printf '\n== %s\n' "$*"; }
erro() { echo "ERRO: $*" >&2; exit 1; }

# shellcheck source=versoes.env
. "$ORIGEM/versoes.env"
# shellcheck source=pacotes.sh
. "$ORIGEM/pacotes.sh"
# shellcheck source=memoria.sh
. "$ORIGEM/memoria.sh"
# shellcheck source=modelos.sh
. "$ORIGEM/modelos.sh"
# shellcheck source=voz.sh
. "$ORIGEM/voz.sh"
# shellcheck source=casa.sh
. "$ORIGEM/casa.sh"

verificar_maquina() {
  passo "Verificar a máquina"
  ((EUID == 0)) || erro "Corre com sudo: sudo ./infra/host/instalar.sh"
  . /etc/os-release
  [[ $ID == ubuntu && $VERSION_ID == 24.04 ]] || erro "Precisa de Ubuntu 24.04; esta máquina tem $PRETTY_NAME."
  case $(uname -m) in
    aarch64) NODE_ARCH=arm64 NODE_SHA256=$NODE_SHA256_ARM64 ;;
    x86_64) NODE_ARCH=x64 NODE_SHA256=$NODE_SHA256_X64 ;;
    *) erro "Processador não suportado: $(uname -m)" ;;
  esac
  [[ -f $PACOTE/packages/openclaw-plugin/dist/index.js && -f $PACOTE/packages/openclaw-memory/dist/cli.js && -f $PACOTE/packages/openclaw-agenda/dist/index.js && -f $PACOTE/packages/openclaw-screen/dist/index.js && -f $PACOTE/packages/openclaw-pc/dist/index.js && -f $PACOTE/packages/openclaw-documents/dist/pdf.worker.js && -f $PACOTE/packages/openclaw-documents/dist/office.worker.js && -f $PACOTE/packages/openclaw-documents/dist/make.worker.js && -f $PACOTE/packages/openclaw-documents/dist/data.trie && -f $PACOTE/packages/openclaw-notes/dist/index.js && -f $PACOTE/packages/openclaw-google/dist/cli.js && -f $PACOTE/packages/openclaw-agents/dist/index.js && -f $PACOTE/agents/pesquisa/AGENTS.md && -f $PACOTE/packages/openclaw-agents/dist/oficina.mjs && -f $PACOTE/agents/programacao/AGENTS.md && -f $PACOTE/agents/documentos/AGENTS.md && -f $PACOTE/agents/coordenacao/AGENTS.md && -f $PACOTE/agents/auditor/AGENTS.md && -f $PACOTE/packages/openclaw-home/dist/cli.js && -f $PACOTE/packages/openclaw-improvements/dist/cli.js && -f $PACOTE/packages/openclaw-watch/dist/index.js && -f $PACOTE/packages/openclaw-watch/dist/lugares.tsv.gz && -f $PACOTE/packages/openclaw-web/dist/index.js && -f $PACOTE/packages/openclaw-models/dist/index.js && -f $PACOTE/packages/voice/dist/cli.js && -f $PACOTE/packages/voice/vozes/astro-br.safetensors && -f $PACOTE/packages/voice/vozes/ola-astro.wav ]] || erro "Pacote incompleto. Usa o ficheiro astro-instalador.tar.gz."
  # Sem isto, fechar as palavras-passe no SSH deixava a VM sem entrada.
  local casa
  casa=$(getent passwd "$ADMIN" | cut -d: -f6)
  [[ $ADMIN != root && -s $casa/.ssh/authorized_keys ]] || erro "O utilizador $ADMIN não tem chave SSH. Entra com a tua chave e usa sudo."
}

instalar_sistema() {
  passo "Pacotes e atualizações do Ubuntu"
  if [[ $VOLTAR == 1 ]]; then
    echo "Ficam os que cá estão."
    return
  fi
  apt_get update -q
  apt_get -qy -o Dpkg::Options::=--force-confold upgrade
  apt_get -qy install --no-install-recommends acl age ca-certificates curl ffmpeg gpg jq logrotate nftables openssh-server postgresql-16 postgresql-16-pgvector python3 unattended-upgrades xz-utils
  timedatectl set-timezone Europe/Lisbon || ln -sf /usr/share/zoneinfo/Europe/Lisbon /etc/localtime
}

endurecer_sistema() {
  passo "Segurança do sistema"
  sed "s/@ADMIN@/$ADMIN/" "$ORIGEM/sistema/sshd.conf" >/etc/ssh/sshd_config.d/00-astro.conf
  install -d -m 755 /run/sshd
  if ! sshd -t; then
    rm /etc/ssh/sshd_config.d/00-astro.conf
    erro "A configuração SSH não é válida e foi retirada."
  fi
  systemctl try-reload-or-restart ssh
  install -m 644 "$ORIGEM/sistema/sysctl.conf" /etc/sysctl.d/90-astro.conf
  sysctl -q -p /etc/sysctl.d/90-astro.conf || echo "Aviso: alguns ajustes do núcleo não foram aceites."
  install -m 644 "$ORIGEM/sistema/atualizacoes.conf" /etc/apt/apt.conf.d/90astro
  install -D -m 644 "$ORIGEM/sistema/journald.conf" /etc/systemd/journald.conf.d/astro.conf
  systemctl restart systemd-journald
  # O rpcbind vem ligado na imagem da Oracle e não faz falta.
  systemctl disable --now rpcbind.socket rpcbind.service 2>/dev/null || true
}

criar_utilizador_e_pastas() {
  passo "Utilizador e pastas"
  getent passwd astro >/dev/null || useradd --system --user-group --no-create-home --home-dir "$DADOS/casa" --shell /usr/sbin/nologin astro
  install -d -m 755 /opt/astro
  install -d -m 750 -o root -g astro "$CFG" "$CFG/openclaw" "$DADOS" "$DADOS/tmp"
  install -d -m 700 -o astro -g astro "$DADOS/openclaw" "$DADOS/casa" "$DADOS/cache" "$DADOS/documentos" "$DADOS/notas" "$DADOS/pc" "$DADOS/vigia"
  # A pasta é do root e tem "sticky bit": o serviço escreve o registo, mas não apaga o travão.
  install -d -m 1770 -o root -g astro "$DADOS/policy" "$DADOS/atualizacao"
  install -d -m 700 -o root -g root /var/lib/astro-atualizar
  install -d -m 750 -o root -g adm /var/backups/astro
}

instalar_tailscale() {
  passo "Tailscale"
  if [[ $VOLTAR == 1 ]]; then
    echo "Fica o que cá está."
    return
  fi
  if [[ ${ASTRO_SEM_TAILSCALE:-} == 1 ]]; then
    echo "Ignorado a pedido (só para testes)."
    return
  fi
  local chave=/usr/share/keyrings/tailscale-archive-keyring.gpg tmp
  tmp=$(mktemp -d)
  curl -fsSL --retry 3 -o "$tmp/chave.gpg" https://pkgs.tailscale.com/stable/ubuntu/noble.noarmor.gpg
  GNUPGHOME=$tmp gpg --batch --quiet --show-keys --with-colons "$tmp/chave.gpg" | awk -F: '/^pub/{p=1} /^fpr/&&p{print $10; p=0}' >"$tmp/fpr"
  [[ $(<"$tmp/fpr") == "$TAILSCALE_CHAVE" ]] || erro "A chave dos pacotes Tailscale não é a esperada."
  install -m 644 "$tmp/chave.gpg" "$chave"
  rm -rf "$tmp"
  echo "deb [signed-by=$chave] https://pkgs.tailscale.com/stable/ubuntu noble main" >/etc/apt/sources.list.d/tailscale.list
  apt_get update -q
  apt_get -qy install tailscale
  systemctl enable --now tailscaled
}

instalar_node() {
  passo "Node.js $NODE_VERSAO"
  if [[ $(/opt/astro/node/bin/node -v 2>/dev/null) == "v$NODE_VERSAO" ]]; then
    echo "Já instalado."
    return
  fi
  local tmp nome=node-v$NODE_VERSAO-linux-$NODE_ARCH
  if [[ $VOLTAR == 1 && -x /opt/astro/$nome/bin/node ]]; then
    echo "Volta o que estava antes."
    ln -sfn "$nome" /opt/astro/node
    return
  fi
  tmp=$(mktemp -d)
  curl -fsSL --retry 3 -o "$tmp/node.tar.xz" "https://nodejs.org/dist/v$NODE_VERSAO/$nome.tar.xz"
  echo "$NODE_SHA256  $tmp/node.tar.xz" | sha256sum -c --quiet || erro "O ficheiro do Node.js não corresponde ao esperado."
  tar -xJf "$tmp/node.tar.xz" -C /opt/astro --no-same-owner
  chmod -R go-w "/opt/astro/$nome"
  ln -sfn "$nome" /opt/astro/node
  rm -rf "$tmp"
}

# Antes de mudar seja o que for. Repetir a mesma versão serve para a reparar, e aí a cópia podia falhar.
copiar_antes_de_atualizar() {
  local atual
  atual=$(cat /opt/astro/VERSAO 2>/dev/null) || return 0
  [[ -d $DADOS/openclaw/agents && $atual != "$(<"$PACOTE/VERSAO")" ]] || return 0
  passo "Cópia de segurança antes de atualizar"
  if [[ ${ASTRO_SEM_COPIA:-} == 1 ]]; then
    echo "Ignorada a pedido."
    return
  fi
  [[ -s $CFG/copia.pub ]] || erro "Há uma versão instalada e as cópias não estão ativas. Corre primeiro: sudo astro copia chave"
  /usr/local/bin/astro copia criar || erro "Não foi possível fazer a cópia. Nada foi alterado. Se a versão instalada estiver avariada, corre outra vez com: sudo ASTRO_SEM_COPIA=1 ./astro/infra/host/instalar.sh"
}

claude_binario() { echo "node_modules/@anthropic-ai/claude-code-linux-$NODE_ARCH/claude"; }

instalar_openclaw() {
  passo "OpenClaw"
  local marca novo=/opt/astro/runtime.novo
  marca=$(cat "$ORIGEM/runtime/package-lock.json" "$ORIGEM/versoes.env" | sha256sum | cut -d' ' -f1)
  if [[ $(cat /opt/astro/runtime/.marca 2>/dev/null) == "$marca" ]]; then
    echo "Já instalado."
    return
  fi
  # Ao voltar a uma versão, o OpenClaw dela ainda cá está.
  if [[ $(cat /opt/astro/runtime.anterior/.marca 2>/dev/null) == "$marca" ]]; then
    echo "Volta o que estava antes."
    systemctl stop astro-gateway
    rm -rf "$novo"
    mv /opt/astro/runtime.anterior "$novo"
    mv /opt/astro/runtime /opt/astro/runtime.anterior
    mv "$novo" /opt/astro/runtime
    return
  fi
  rm -rf "$novo"
  install -d -m 755 "$novo"
  install -m 644 "$ORIGEM/runtime/package.json" "$ORIGEM/runtime/package-lock.json" "$novo/"
  # npm ci confirma a soma de cada pacote. Só o OpenClaw corre o seu script de instalação.
  (
    export PATH=/opt/astro/node/bin:$PATH npm_config_update_notifier=false
    cd "$novo"
    npm ci --omit=dev --ignore-scripts --no-audit --no-fund
    npm rebuild openclaw
  )
  [[ $("$novo/$(claude_binario)" --version) == "$(jq -r '.optionalDependencies | to_entries[0].value' "$novo/package.json") "* ]] || erro "O Claude Code não corre nesta máquina."
  # Se a pasta-mãe tiver ACL herdadas, o npm cria ficheiros que qualquer utilizador altera.
  # O OpenClaw ignora esses plugins, incluindo o do modelo de IA.
  setfacl -R -b -k "$novo"
  chmod -R go-w "$novo"
  echo "$marca" >"$novo/.marca"

  if [[ -d /opt/astro/runtime ]]; then
    systemctl stop astro-gateway
    rm -rf /opt/astro/runtime.anterior
    mv /opt/astro/runtime /opt/astro/runtime.anterior
  fi
  mv "$novo" /opt/astro/runtime
}

instalar_astro() {
  passo "ASTRO: serviço, plugins e configuração"
  rm -rf /opt/astro/host.novo
  cp -r "$ORIGEM" /opt/astro/host.novo
  rm -rf /opt/astro/host
  mv /opt/astro/host.novo /opt/astro/host
  rm -rf /opt/astro/packages /opt/astro/agents
  cp -r "$PACOTE/packages" "$PACOTE/agents" /opt/astro/
  # O OpenClaw exige esta pasta em cada agente para chamar o Claude Code. Fica vazia: ver CLAUDE_CODE_TMPDIR em ambiente.env.
  local agente
  for agente in /opt/astro/agents/*/; do mkdir -p "$agente.openclaw/tmp"; done
  # A memória, a agenda, o Google, os agentes e a voz usam módulos nativos, instalados com o OpenClaw.
  ln -s ../../runtime/node_modules /opt/astro/packages/openclaw-memory/node_modules
  ln -s ../../runtime/node_modules /opt/astro/packages/openclaw-agenda/node_modules
  ln -s ../../runtime/node_modules /opt/astro/packages/openclaw-agents/node_modules
  ln -s ../../runtime/node_modules /opt/astro/packages/openclaw-google/node_modules
  ln -s ../../runtime/node_modules /opt/astro/packages/openclaw-home/node_modules
  ln -s ../../runtime/node_modules /opt/astro/packages/openclaw-pc/node_modules
  ln -s ../../runtime/node_modules /opt/astro/packages/openclaw-notes/node_modules
  ln -s ../../runtime/node_modules /opt/astro/packages/openclaw-improvements/node_modules
  ln -s ../../runtime/node_modules /opt/astro/packages/openclaw-watch/node_modules
  ln -s ../../runtime/node_modules /opt/astro/packages/voice/node_modules
  install -m 644 "$PACOTE/VERSAO" "$PACOTE/DATA" /opt/astro/
  chown -R root:root /opt/astro
  chmod -R u=rwX,go=rX /opt/astro/host /opt/astro/packages /opt/astro/agents
  install -m 755 "$ORIGEM/astro" /usr/local/bin/astro
  install -d -m 755 /opt/astro/bin
  # A raiz vazia da oficina: o systemd monta lá só o que um programa pode ver.
  install -d -m 755 /opt/astro/oficina
  setfacl -b -k /opt/astro/oficina
  ln -sfn "../runtime/$(claude_binario)" /opt/astro/bin/claude

  # A configuração é do root: o serviço lê-a, mas não a altera.
  install -m 640 -g astro "$PACOTE/infra/openclaw/openclaw.json5" "$CFG/openclaw/base.json5"
  local f
  for f in modelo rede; do
    [[ -f $CFG/openclaw/$f.json5 ]] || echo '{}' >"$CFG/openclaw/$f.json5"
  done
  if [[ -n $(modelos_ligados) ]]; then modelos_escrever; fi
  # shellcheck disable=SC2016 # $include é uma chave do OpenClaw, não uma variável.
  echo '{ $include: ["./base.json5", "./modelo.json5", "./rede.json5"] }' >"$CFG/openclaw/openclaw.json"
  chown root:astro "$CFG"/openclaw/*
  chmod 640 "$CFG"/openclaw/*
  if [[ ! -s $CFG/gateway.env ]]; then
    (umask 077; printf 'OPENCLAW_GATEWAY_TOKEN=%s\n' "$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')" >"$CFG/gateway.env")
  fi

  # Vazio quer dizer a voz por omissão do pacote.
  [[ -f $CFG/voz.env ]] || echo 'ASTRO_VOICE=' >"$CFG/voz.env"

  install -m 644 "$ORIGEM/sistema/logrotate.conf" /etc/logrotate.d/astro
  install -m 644 "$ORIGEM"/systemd/* /etc/systemd/system/
  cat >/etc/update-motd.d/99-astro <<'MOTD'
#!/bin/sh
[ -s /var/lib/astro-monitor/problemas ] && { echo; echo "ASTRO, avisos:"; sed 's/^/  - /' /var/lib/astro-monitor/problemas; echo; }
exit 0
MOTD
  chmod 755 /etc/update-motd.d/99-astro
  systemctl daemon-reload
}

instalar_memoria() {
  passo "Memória: modelos de pesquisa (cerca de 900 MB na primeira vez)"
  install -d -m 755 /opt/astro/modelos
  setfacl -b -k /opt/astro/modelos
  # Confirma a soma de cada ficheiro. Se a ligação falhar, continua no que faltava.
  local tentativa
  for tentativa in 1 2 3; do
    ASTRO_MODEL_DIR=/opt/astro/modelos /opt/astro/node/bin/node /opt/astro/packages/openclaw-memory/dist/cli.js download-model && break
    ((tentativa < 3)) || erro "Não foi possível descarregar os modelos da memória. Corre o instalador outra vez."
    sleep 20
  done
  chmod -R u=rwX,go=rX /opt/astro/modelos

  passo "Memória: base de dados"
  local conf=/etc/postgresql/16/main/conf.d/astro.conf
  if ! cmp -s "$ORIGEM/sistema/postgresql.conf" "$conf"; then
    install -D -m 644 "$ORIGEM/sistema/postgresql.conf" "$conf"
    systemctl restart postgresql@16-main
  fi
  systemctl enable --quiet --now postgresql
  memoria_base astro
  memoria_atualizar astro
}

instalar_voz() {
  passo "Voz: modelos (cerca de 1,3 GB na primeira vez)"
  local tentativa
  for tentativa in 1 2 3; do
    voz_descarregar "" && break
    ((tentativa < 3)) || erro "Não foi possível descarregar os modelos da voz. Corre o instalador outra vez."
    sleep 20
  done
}

atualizar_casa() {
  casa_ligada || return 0
  if [[ -e $DADOS/policy/brake ]] && ! systemctl is-enabled --quiet astro-casa; then
    echo "A casa fica parada, como o ASTRO: foi feita aqui a cópia para mudar de VM."
    return
  fi
  passo "Casa: Home Assistant"
  casa_instalar || echo "Aviso: a casa não ficou a funcionar. O resto do ASTRO funciona sem ela."
}

arrancar() {
  passo "Arrancar"
  systemctl enable --quiet astro-firewall astro-gateway astro-voz.socket astro-voz.service astro-oficina.socket astro-backup.timer astro-monitor.timer astro-atualizar.path
  systemctl restart astro-firewall
  systemctl stop astro-voz.service
  systemctl restart astro-voz.socket
  systemctl start astro-voz.service
  systemctl restart astro-oficina.socket || echo "Aviso: a oficina não arrancou. O ASTRO funciona, mas não executa programas."
  voz_esperar || echo "Aviso: a voz não respondeu. O resto do ASTRO funciona sem ela."
  if [[ -e $DADOS/policy/brake ]]; then
    echo "O travão está puxado: o ASTRO fica parado."
  elif ! systemctl restart astro-gateway; then
    journalctl -u astro-gateway -n 40 --no-pager
    erro "O Gateway não arrancou. As mensagens estão acima."
  fi
  systemctl restart astro-backup.timer astro-monitor.timer astro-atualizar.path
  if [[ -s $CFG/atualizar.env ]]; then systemctl enable --quiet --now astro-procurar.timer; fi
  /opt/astro/host/monitor.sh || true
}

# Para uma atualização que falhe poder voltar a esta versão sem ninguém trazer o ficheiro.
guardar_pacote() {
  local destino=/var/lib/astro-atualizar/instalado
  [[ $PACOTE != "$destino/astro" ]] || return 0
  rm -rf "$destino.novo"
  mkdir -m 700 "$destino.novo"
  cp -r "$PACOTE" "$destino.novo/astro"
  rm -rf "$destino"
  mv "$destino.novo" "$destino"
}

verificar_maquina
copiar_antes_de_atualizar
instalar_sistema
endurecer_sistema
criar_utilizador_e_pastas
instalar_tailscale
instalar_node
instalar_openclaw
instalar_astro
instalar_memoria
instalar_voz
atualizar_casa
arrancar
guardar_pacote

passo "Instalação concluída"
astro estado
