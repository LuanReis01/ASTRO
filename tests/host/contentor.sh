#!/usr/bin/env bash
# Corre tests/host/instalacao.sh num contentor com systemd. Precisa de Docker.
# TESTE_CA, opcional: certificado extra, para redes com proxy.
# TESTE_MODELOS, opcional: pasta com os modelos da memória já descarregados. O instalador verifica-os.
# TESTE_CASA=1, opcional: testa também a casa, com o Home Assistant real.
# TESTE_LIMITES, opcional: limites do contentor, por exemplo "--cpus=2 --memory=8g --memory-swap=8g".
set -euo pipefail
cd "$(dirname "$0")/../.."

scripts/empacotar.sh
docker build -q -t astro-teste tests/host
docker rm -f astro-teste >/dev/null 2>&1 || true
# shellcheck disable=SC2086 # São várias opções.
docker run -d --name astro-teste ${TESTE_LIMITES:-} --privileged --cgroupns=private --tmpfs /run --tmpfs /tmp:exec --volume /var/lib/containers astro-teste >/dev/null
trap 'docker rm -fv astro-teste >/dev/null' EXIT
until docker exec astro-teste systemctl is-active -q multi-user.target 2>/dev/null; do sleep 1; done
docker cp -q dist/astro-instalador.tar.gz astro-teste:/root/
docker cp -q tests/host/instalacao.sh astro-teste:/root/
docker cp -q tests/host/navegador.mjs astro-teste:/root/
docker cp -q tests/host/ia-falsa.mjs astro-teste:/root/
docker cp -q tests/host/github-falso.mjs astro-teste:/root/
docker cp -q tests/integration/fake-google.ts astro-teste:/root/
docker cp -q tests/integration/fake-task.ts astro-teste:/root/
docker cp -q tests/casa-falsa astro-teste:/root/
if [[ -n ${TESTE_CA:-} ]]; then
  docker cp -q "$TESTE_CA" astro-teste:/usr/local/share/ca-certificates/teste.crt
  docker exec astro-teste update-ca-certificates >/dev/null 2>&1
fi
if [[ -n ${TESTE_MODELOS:-} ]]; then
  docker exec astro-teste mkdir -p /opt/astro/modelos
  tar -C "$TESTE_MODELOS" -ch . | docker exec -i astro-teste tar -C /opt/astro/modelos -x --no-same-owner
fi
docker exec -e ASTRO_MAQUINA_DESCARTAVEL=1 -e ASTRO_MIGRACAO_PARA -e TESTE_CASA -e ASTRO_SEM_TAILSCALE="${ASTRO_SEM_TAILSCALE:-}" \
  -e NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt \
  astro-teste /root/instalacao.sh /root/astro-instalador.tar.gz
