#!/usr/bin/env bash
# Corre a cada minuto. Reinicia o Gateway se ele bloquear e avisa quando algo muda.
set -uo pipefail

estado=/var/lib/astro-monitor
mkdir -p "$estado"
problemas=()
# Os nomes dos problemas, para o ASTRO os contar por palavras dele (packages/openclaw-watch/src/health.ts).
nomes=()
problema() { nomes+=("$1"); problemas+=("$2"); }

# --- Gateway ---
[[ ! -e /var/lib/astro/policy/pausa ]] || problema pausa "O ASTRO foi parado na página dele. Para o voltar a ligar, abre a página ou corre: sudo astro soltar"
falhas=$(cat "$estado/falhas" 2>/dev/null || echo 0)
if [[ -e /var/lib/astro/policy/brake ]]; then
  problema travao "Travão de emergência puxado: o ASTRO está parado."
  falhas=0
elif [[ $(systemctl is-active astro-atualizar) == activating ]]; then
  # O dono sabe que ele fica uns minutos sem responder.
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
  ((falhas >= 5)) && problema gateway "O Gateway não responde."
fi
echo "$falhas" >"$estado/falhas"

# --- Memória ---
# shellcheck source=memoria.sh
. /opt/astro/host/memoria.sh
[[ -n $(memoria_factos) ]] || problema memoria "A memória não responde. O ASTRO conversa, mas não se lembra de nada."

# --- Voz ---
# shellcheck source=voz.sh
. /opt/astro/host/voz.sh
voz_estado >/dev/null || problema voz "A voz não responde. O ASTRO continua a funcionar por texto."

# --- Casa ---
# shellcheck source=casa.sh
. /opt/astro/host/casa.sh
if casa_ligada && ! casa_responde; then problema casa "A casa não responde. O ASTRO não consegue mexer na luz nem na Alexa."; fi

# --- Rede privada ---
if [[ -e /etc/astro/tailscale-ligado ]]; then
  ts=$(timeout 10 tailscale status --json 2>/dev/null || echo '{}')
  [[ $(jq -r '.BackendState // ""' <<<"$ts") == Running ]] || problema rede "O Tailscale está desligado."
  validade=$(jq -r '.Self.KeyExpiry // ""' <<<"$ts")
  if [[ -n $validade ]] && (($(date -d "$validade" +%s) - $(date +%s) < 14 * 86400)); then
    problema rede-chave "A chave Tailscale da VM expira em menos de 14 dias. Desativar a expiração na consola do Tailscale."
  fi
fi

# --- Recursos ---
disco=$(df --output=pcent / | tail -1 | tr -dc 0-9)
((disco >= 85)) && problema disco "Disco acima de 85%."
livre=$(awk '/^MemTotal/{t=$2} /^MemAvailable/{a=$2} END{print int(a*100/t)}' /proc/meminfo)
((livre < 10)) && problema ram "RAM quase esgotada."

# --- Cópias de segurança ---
if [[ ! -s /etc/astro/copia.pub ]]; then
  problema copia-chave "Cópias de segurança por ativar: sudo astro copia chave"
elif [[ -z $(find /var/backups/astro -name '*.age' -mmin -2160 -print -quit 2>/dev/null) ]]; then
  problema copia-velha "Sem cópia de segurança há mais de 36 horas."
fi

# --- Avisar só quando muda ---
novo=''
if ((${#problemas[@]})); then novo=$(printf '%s\n' "${problemas[@]}"); fi
printf '%s' "$novo" >"$estado/problemas"
touch "$estado/ultima-verificacao"

# O ASTRO lê este ficheiro para dizer como está. Não leva nada secreto. Cada problema guarda a hora a que começou.
ligada=false
if casa_ligada; then ligada=true; fi
copia=$(find /var/backups/astro -name '*.age' -printf '%T@\n' 2>/dev/null | sort -n | tail -1)
antes=$(jq -ce '.problems' "$estado/estado.json" 2>/dev/null) || antes='{}'
if jq -n --argjson before "$antes" --argjson home "$ligada" --argjson disk "$disco" --argjson free "$livre" --arg backup "${copia%.*}" \
  '(now | floor) as $now | {at: $now, home: $home, disk: $disk, memory: (100 - $free), backup: ($backup | if . == "" then null else tonumber end),
    problems: ($ARGS.positional | map({key: ., value: ($before[.] // $now)}) | from_entries)}' \
  --args "${nomes[@]}" >"$estado/estado.novo"; then
  chmod 755 "$estado" && chmod 644 "$estado/estado.novo" && mv "$estado/estado.novo" "$estado/estado.json"
fi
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
