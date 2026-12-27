# shellcheck shell=bash
# Funções do serviço de voz, usadas pelo instalador e pelo comando "astro".

# Descarrega o que faltar para a voz escolhida, ou para a de VOZ, e confirma a soma de cada ficheiro.
voz_descarregar() ( # voz_descarregar [VOZ]
  # shellcheck source=/dev/null
  . /etc/astro/voz.env
  install -d -m 755 /opt/astro/modelos/voz
  ASTRO_VOICE=${1:-$ASTRO_VOICE} ASTRO_VOICE_MODEL_DIR=/opt/astro/modelos/voz \
    /opt/astro/node/bin/node /opt/astro/packages/voice/dist/cli.js download || exit 1
  chmod -R u=rwX,go=rX /opt/astro/modelos/voz
)

# A voz em uso. Falha se o serviço não responder.
voz_estado() {
  ASTRO_VOICE_SOCKET=/run/astro-voz.sock timeout 10 /opt/astro/node/bin/node /opt/astro/packages/voice/dist/cli.js status 2>/dev/null
}

# O socket responde logo que o modelo carrega, o que demora alguns segundos.
voz_esperar() {
  local i
  for i in 1 2 3 4 5 6; do voz_estado >/dev/null && return 0; sleep "$i"; done
  return 1
}
