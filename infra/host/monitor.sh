#!/usr/bin/env bash
# Corre a cada minuto. Reinicia o Gateway se ele bloquear e avisa quando algo muda.
set -uo pipefail

estado=/var/lib/astro-monitor
mkdir -p "$estado"
problemas=()

# --- Gateway ---
[[ ! -e /var/lib/astro/policy/pausa ]] || problemas+=("O ASTRO foi parado na página dele. Para o voltar a ligar, abre a página ou corre: sudo astro soltar")
falhas=$(cat "$estado/falhas" 2>/dev/null || echo 0)
if [[ -e /var/lib/astro/policy/brake ]]; then
  problemas+=("Travão de emergência puxado: o ASTRO está parado.")
  falhas=0
elif curl -fsS -m 10 -o /dev/null http://127.0.0.1:18789/readyz 2>/dev/null; then
  falhas=0
else
  falhas=$((falhas + 1))
  # O systemd trata das quedas. Aqui trata-se do processo vivo que deixou de responder.
  if ((falhas % 3 == 0)) && systemctl is-active --quiet astro-gateway; then
    echo "O Gateway não responde há $falhas minutos. A reiniciar."
    systemctl restart --no-block astro-gateway
  fi
  ((falhas >= 5)) && problemas+=("O Gateway não responde.")
fi
echo "$falhas" >"$estado/falhas"

# --- Memória ---
# shellcheck source=memoria.sh
. /opt/astro/host/memoria.sh
[[ -n $(memoria_factos) ]] || problemas+=("A memória não responde. O ASTRO conversa, mas não se lembra de nada.")

# --- Voz ---
# shellcheck source=voz.sh
. /opt/astro/host/voz.sh
voz_estado >/dev/null || problemas+=("A voz não responde. O ASTRO continua a funcionar por texto.")

# --- Casa ---
# shellcheck source=casa.sh
. /opt/astro/host/casa.sh
if casa_ligada && ! casa_responde; then problemas+=("A casa não responde. O ASTRO não consegue mexer na luz nem na Alexa."); fi

# --- Rede privada ---
if [[ -e /etc/astro/tailscale-ligado ]]; then
  ts=$(timeout 10 tailscale status --json 2>/dev/null || echo '{}')
  [[ $(jq -r '.BackendState // ""' <<<"$ts") == Running ]] || problemas+=("O Tailscale está desligado.")
  validade=$(jq -r '.Self.KeyExpiry // ""' <<<"$ts")
  if [[ -n $validade ]] && (($(date -d "$validade" +%s) - $(date +%s) < 14 * 86400)); then
    problemas+=("A chave Tailscale da VM expira em menos de 14 dias. Desativar a expiração na consola do Tailscale.")
  fi
fi

# --- Recursos ---
disco=$(df --output=pcent / | tail -1 | tr -dc 0-9)
((disco >= 85)) && problemas+=("Disco acima de 85%.")
livre=$(awk '/^MemTotal/{t=$2} /^MemAvailable/{a=$2} END{print int(a*100/t)}' /proc/meminfo)
((livre < 10)) && problemas+=("RAM quase esgotada.")

# --- Cópias de segurança ---
if [[ ! -s /etc/astro/copia.pub ]]; then
  problemas+=("Cópias de segurança por ativar: sudo astro copia chave")
elif [[ -z $(find /var/backups/astro -name '*.age' -mmin -2160 -print -quit 2>/dev/null) ]]; then
  problemas+=("Sem cópia de segurança há mais de 36 horas.")
fi

# --- Avisar só quando muda ---
novo=''
if ((${#problemas[@]})); then novo=$(printf '%s\n' "${problemas[@]}"); fi
printf '%s' "$novo" >"$estado/problemas"
touch "$estado/ultima-verificacao"
anterior=$(cat "$estado/avisado" 2>/dev/null || true)
[[ $novo == "$anterior" ]] && exit 0

mensagem=${novo:-"ASTRO recuperado: está tudo bem."}
echo "$mensagem"
if [[ -s /etc/astro/alertas.url ]]; then
  # O endereço é secreto, por isso não vai na linha de comandos.
  curl -fsS -m 15 -o /dev/null --data-binary "$mensagem" \
    -K <(printf 'url = "%s"\n' "$(</etc/astro/alertas.url)") || exit 0
fi
printf '%s' "$novo" >"$estado/avisado"
