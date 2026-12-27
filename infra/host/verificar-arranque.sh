#!/usr/bin/env bash
# Corre como ExecStartPost. Falha, e com isso para o serviço, se o Gateway não
# ficar pronto ou se uma chamada de ferramenta não passar pelo plugin astro-policy.
set -euo pipefail

registo=/var/lib/astro/policy/audit.jsonl
base=http://127.0.0.1:18789

contar() { grep -c '"tool":"sessions_search"' "$registo" 2>/dev/null || true; }

for ((i = 0; ; i++)); do
  curl -fsS -m 5 -o /dev/null "$base/readyz" 2>/dev/null && break
  # No primeiro instante o processo ainda é do root e o ProtectProc esconde-o.
  if ((i >= 3)) && [[ -n ${MAINPID:-} && ! -d /proc/$MAINPID ]]; then
    echo "O Gateway terminou durante o arranque." >&2
    exit 1
  fi
  if ((i >= 100)); then
    echo "O Gateway não ficou pronto a tempo." >&2
    exit 1
  fi
  sleep 2
done

antes=$(contar)
# O token vai por um descritor, para não aparecer na lista de processos.
codigo=$(curl -sS -m 30 -o /dev/null -w '%{http_code}' \
  -H @<(printf 'authorization: Bearer %s\n' "$OPENCLAW_GATEWAY_TOKEN") \
  -H 'content-type: application/json' \
  -d '{"tool":"sessions_search","args":{"query":"astro"}}' "$base/tools/invoke")
depois=$(contar)

if ((${depois:-0} <= ${antes:-0})); then
  echo "O plugin astro-policy não registou a chamada de teste (HTTP $codigo). Serviço recusado." >&2
  exit 1
fi
echo "Gateway pronto e plugin astro-policy ativo."
