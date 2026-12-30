# shellcheck shell=bash
# Instalar pacotes do Ubuntu, usado pelo instalador e pelo comando "astro".

APT_ESPERA=${APT_ESPERA:-900}  # segundos

# O apt-get, mas à espera da sua vez: o Ubuntu instala atualizações sozinho, e enquanto o faz mais ninguém pode.
# O apt sabe esperar pelo dpkg (DPkg::Lock::Timeout), mas não pela lista de pacotes. Bloqueado, falha antes de mudar alguma coisa.
apt_get() {
  local mensagens codigo ate=$((SECONDS + APT_ESPERA)) avisou=
  mensagens=$(mktemp)
  while true; do
    codigo=0
    LC_ALL=C.UTF-8 apt-get "$@" 2>"$mensagens" || codigo=$?
    if ((codigo == 0)) || ! grep -q "Could not get lock" "$mensagens"; then break; fi
    if ((SECONDS >= ate)); then
      echo "ERRO: o Ubuntu continua ocupado com outra instalação ao fim de $((APT_ESPERA / 60)) minutos. Espera que acabe e corre isto outra vez. Se durar mais de uma hora, reinicia a VM." >&2
      break
    fi
    [[ $avisou ]] || echo "O Ubuntu está a instalar atualizações. À espera que acabe, até $((APT_ESPERA / 60)) minutos."
    avisou=1
    sleep 5
  done
  cat "$mensagens" >&2
  rm -f "$mensagens"
  return "$codigo"
}
