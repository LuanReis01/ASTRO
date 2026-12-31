# shellcheck shell=bash
# Atualizações do ASTRO, usadas pelo comando "astro". O dono autoriza cada uma na conversa.
# A VM só lê os pacotes que o GitHub construiu e testou a partir do main: nunca código por juntar.

ATUALIZACOES=/var/lib/astro-atualizar
# O que o ASTRO vê e onde deixa o pedido. É do root e tem "sticky bit": o serviço não muda o que o root lá pôs.
AVISOS=$DADOS/atualizacao
REPOSITORIO=LuanReis01/ASTRO
MAIOR_PACOTE=$((100 * 1024 * 1024))

atualizar_ligado() { [[ -s $CFG/atualizar.env ]]; }

github() { # github FICHEIRO_COM_CODIGO CAMINHO [curl...]
  local codigo base=https://api.github.com
  codigo=$(sed -n 's/^ASTRO_GITHUB_CODIGO=//p' "$1")
  # Só para testes, e só nesta máquina.
  if [[ ${ASTRO_GITHUB_FALSO:-} =~ ^http://127\.0\.0\.1:[0-9]+$ ]]; then base=$ASTRO_GITHUB_FALSO; fi
  # O código vai por um descritor, para não aparecer na lista de processos. O curl não o leva para o endereço do ficheiro.
  curl -fsSL --connect-timeout 15 -m 300 --retry 2 -H @<(printf 'authorization: Bearer %s\n' "$codigo") -H 'accept: application/vnd.github+json' \
    -H 'x-github-api-version: 2022-11-28' "${@:3}" "$base/repos/$REPOSITORIO/$2"
}

# O último pacote do main que passou em todos os testes: linha com o número da corrida e a versão.
atualizar_ultima() { # atualizar_ultima FICHEIRO_COM_CODIGO
  github "$1" 'actions/workflows/instalador.yml/runs?branch=main&status=success&per_page=20' | jq -r --arg r "$REPOSITORIO" \
    'first(.workflow_runs[] | select(.head_branch == "main" and .conclusion == "success" and (.event == "push" or .event == "workflow_dispatch")
      and (.head_repository.full_name | ascii_downcase) == ($r | ascii_downcase))) | "\(.id) \(.head_sha[:12])"'
}

# Escreve onde o ASTRO lê, sem seguir atalhos que lá estejam.
atualizar_avisar() { # atualizar_avisar NOME <JSON
  local tmp
  tmp=$(mktemp "$AVISOS/.novo.XXXXXX")
  cat >"$tmp"
  chown root:astro "$tmp"
  chmod 640 "$tmp"
  mv -fT "$tmp" "$AVISOS/$1"
}

atualizar_procurar() (
  atualizar_ligado || exit 0
  exec 9>"$ATUALIZACOES/tranca"
  flock -n 9 || { echo "Já se está a procurar ou a instalar."; exit 0; }
  linha=$(atualizar_ultima "$CFG/atualizar.env") || erro "O GitHub não respondeu, ou o código de acesso já não serve."
  read -r corrida versao <<<"$linha"
  [[ $corrida =~ ^[0-9]+$ && $versao =~ ^[0-9a-f]{12}$ ]] || { echo "Ainda não há nenhum pacote pronto."; exit 0; }
  if [[ $versao == "$(</opt/astro/VERSAO)" || $versao == "$(cat "$ATUALIZACOES/novo/astro/VERSAO" 2>/dev/null)" ]] \
    || grep -qxF "$versao" "$ATUALIZACOES/recusadas" 2>/dev/null; then echo "Não há nada de novo."; exit 0; fi

  tmp=$(mktemp -d "$ATUALIZACOES/tmp.XXXXXX")
  trap 'rm -rf "$tmp"' EXIT
  github "$CFG/atualizar.env" "actions/runs/$corrida/artifacts" \
    | jq -r 'first(.artifacts[] | select(.name == "astro-instalador" and (.expired | not))) | "\(.id) \(.digest) \(.size_in_bytes)"' >"$tmp/pacote"
  read -r id soma tamanho <"$tmp/pacote" || { echo "O pacote já não está no GitHub."; exit 0; }
  [[ $id =~ ^[0-9]+$ && $soma =~ ^sha256:[0-9a-f]{64}$ && $tamanho =~ ^[0-9]+$ ]] || erro "O GitHub não disse a soma do pacote."
  ((tamanho <= MAIOR_PACOTE)) || erro "O pacote é grande demais."
  github "$CFG/atualizar.env" "actions/artifacts/$id/zip" --max-filesize "$MAIOR_PACOTE" -o "$tmp/pacote.zip"
  echo "${soma#sha256:}  $tmp/pacote.zip" | sha256sum -c --quiet || erro "O pacote não corresponde ao que o GitHub construiu."
  python3 -I -c 'import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); sys.stdout.buffer.write(z.read("astro-instalador.tar.gz"))' "$tmp/pacote.zip" >"$tmp/astro.tar.gz"
  mkdir "$tmp/novo"
  tar -xzf "$tmp/astro.tar.gz" -C "$tmp/novo" --no-same-owner
  [[ $(<"$tmp/novo/astro/VERSAO") == "$versao" ]] || erro "O pacote não é da versão que o GitHub indicou."
  # Uma versão instalada à mão pode ser mais nova do que a última construída.
  (($(<"$tmp/novo/astro/DATA") > $(cat /opt/astro/DATA 2>/dev/null || echo 0))) || { echo "A versão instalada é mais nova."; exit 0; }
  jq --arg v "$versao" '{versao: $v, titulo: .titulo, novidades: .novidades}' "$tmp/novo/astro/infra/host/novidades.json" >"$tmp/pronta.json"
  rm -rf "$ATUALIZACOES/novo"
  mv "$tmp/novo" "$ATUALIZACOES/novo"
  atualizar_avisar pronta.json <"$tmp/pronta.json"
  ok "A versão $versao está pronta. O ASTRO vai perguntar-te se a instala."
)

# O que é preciso para voltar atrás sem a chave das cópias, que só o dono tem. O Gateway tem de estar parado.
atualizar_guardar() { # atualizar_guardar PASTA
  mkdir -m 700 "$1"
  memoria_guardar "$1/memoria.dump" && cp -a "$CFG" "$1/etc" && cp -a "$DADOS/openclaw" "$1/openclaw" && cp -a "$DADOS/pc" "$1/pc"
}

atualizar_voltar() { # atualizar_voltar PASTA ADMIN
  systemctl stop astro-gateway || true
  # Sem as migrações da versão que falhou.
  memoria_encher "$1/memoria.dump" astro_reposta || return 1
  como_postgres dropdb --if-exists astro_anterior 2>/dev/null
  memoria_trocar astro_reposta astro_anterior || return 1
  como_postgres dropdb astro_anterior
  local pasta
  for pasta in openclaw pc; do
    rm -rf "${DADOS:?}/$pasta"
    cp -a "$1/$pasta" "$DADOS/$pasta" || return 1
  done
  cp -a "$1/etc/." "$CFG/" || return 1
  SUDO_USER=$2 ASTRO_SEM_COPIA=1 ASTRO_VOLTAR=1 "$ATUALIZACOES/instalado/astro/infra/host/instalar.sh" && systemctl is-active --quiet astro-gateway
}

atualizar_contar() { # atualizar_contar RESULTADO VERSAO
  jq -n --arg r "$1" --arg v "$2" '{versao: $v, resultado: $r, quando: (now | floor)}' | atualizar_avisar resultado.json
}

# O dono já autorizou esta versão. Se ela não ficar a funcionar, volta à anterior, com os dados de antes.
atualizar_instalar() {
  local pedida versao admin ponto=$ATUALIZACOES/ponto livre
  # Antes de comparar: uma procura a meio ainda podia trocar o pacote por outro que o dono não autorizou.
  exec 9>"$ATUALIZACOES/tranca"
  flock 9
  # Quem escreve o pedido é o Gateway: só vale se for a versão que o root descarregou e confirmou.
  pedida=$(timeout 5 head -c 64 "$AVISOS/pedido" 2>/dev/null | tr -dc 0-9a-f || true)
  rm -f "$AVISOS/pedido"
  versao=$(cat "$ATUALIZACOES/novo/astro/VERSAO" 2>/dev/null || true)
  [[ -n $versao && $pedida == "$versao" ]] || erro "O pedido não corresponde à versão pronta. Nada foi alterado."
  admin=$(awk '$1 == "AllowUsers" {print $2}' /etc/ssh/sshd_config.d/00-astro.conf)
  livre=$(df --output=avail -B1M "$ATUALIZACOES" | tail -1)
  if [[ -e $TRAVAO || ! -x $ATUALIZACOES/instalado/astro/infra/host/instalar.sh || -z $admin ]] || ((livre < 6000)); then
    atualizar_contar adiada "$versao"
    erro "Não se pode atualizar agora: o travão está puxado, falta espaço ou falta o pacote da versão instalada."
  fi
  # O tempo de o ASTRO acabar de responder.
  sleep "${ASTRO_ATUALIZAR_ESPERA:-20}"
  # O encaminhamento seguinte apaga a oferta, para não a repetir enquanto instala.
  rm -f "$AVISOS/pronta.json"
  rm -rf "$ponto"
  systemctl stop astro-gateway
  if ! atualizar_guardar "$ponto"; then
    rm -rf "$ponto"
    systemctl start astro-gateway || true
    atualizar_contar adiada "$versao"
    erro "Não foi possível guardar o estado atual. Nada foi alterado."
  fi
  if SUDO_USER=$admin "$ATUALIZACOES/novo/astro/infra/host/instalar.sh" 9>&- && systemctl is-active --quiet astro-gateway && [[ $(</opt/astro/VERSAO) == "$versao" ]]; then
    rm -rf "$ponto" "$ATUALIZACOES/novo"
    atualizar_contar instalada "$versao"
    ok "Versão $versao instalada."
    return
  fi
  echo "$versao" >>"$ATUALIZACOES/recusadas"
  echo "A versão $versao não ficou a funcionar. A voltar à anterior."
  if atualizar_voltar "$ponto" "$admin" 9>&-; then
    rm -rf "$ponto" "$ATUALIZACOES/novo"
    atualizar_contar falhou "$versao"
    erro "A versão $versao falhou. O ASTRO voltou à anterior, com os dados de antes."
  fi
  atualizar_contar avariada "$versao"
  erro "A versão $versao falhou e não foi possível voltar à anterior. Os dados de antes estão em $ponto."
}

cmd_atualizar() {
  local codigo novo=$CFG/atualizar.env.novo
  case ${1:-} in
    "")
      echo "Precisas de um código do GitHub que só lê os pacotes. O guia é infra/melhorias/atualizar.md."
      codigo=$(ler_segredo "Código do GitHub")
      [[ $codigo =~ ^github_pat_[A-Za-z0-9_]+$ ]] || erro "O código começa por github_pat_. Nada foi alterado."
      (umask 077; printf 'ASTRO_GITHUB_CODIGO=%s\n' "$codigo" >"$novo")
      atualizar_ultima "$novo" >/dev/null || { rm -f "$novo"; erro "O GitHub não aceitou o código. Nada foi alterado."; }
      mv "$novo" "$CFG/atualizar.env"
      systemctl enable --quiet --now astro-procurar.timer
      ok "Pronto. Quando houver uma versão nova, o ASTRO pergunta-te se a instala."
      ;;
    procurar)
      atualizar_ligado || erro "As atualizações não estão ligadas. Começa por: sudo astro atualizar"
      atualizar_procurar
      ;;
    instalar) atualizar_instalar ;;
    desligar)
      atualizar_ligado || erro "As atualizações não estão ligadas."
      systemctl disable --quiet --now astro-procurar.timer
      rm -rf "$CFG/atualizar.env" "$ATUALIZACOES/novo" "$AVISOS/pronta.json"
      ok "Desligadas. Apaga também o código em https://github.com/settings/personal-access-tokens"
      ;;
    *) erro "Uso: sudo astro atualizar [procurar|desligar]" ;;
  esac
}
