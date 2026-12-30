#!/usr/bin/env bash
# Corre como ExecStartPre. Se a pessoa mandou apagar tudo na página, apaga as conversas antes de o Gateway abrir:
# o OpenClaw guarda-as em bases de dados e em cópias suas, e o Claude Code guarda as que passaram por ele.
set -euo pipefail

pedido=${1:-/var/lib/astro/policy/apagar-conversas}
[[ -e $pedido ]] || exit 0
: "${OPENCLAW_STATE_DIR:?}" "${HOME:?}"
rm -rf -- "$OPENCLAW_STATE_DIR/agents" "$OPENCLAW_STATE_DIR/logs"
# Do Claude Code ficam só a sessão da conta e a configuração.
rm -rf -- "$HOME/.claude/"{projects,sessions,history.jsonl,todos,file-history,shell-snapshots,paste-cache,session-env,debug} "$HOME/.cache/claude-cli-nodejs"
# Só no fim: se algo falhar, repete no arranque seguinte.
rm -f -- "$pedido"
echo "Conversas apagadas, a pedido da pessoa."
