#!/usr/bin/env bash
# Cria dist/astro-instalador.tar.gz, o único ficheiro que se copia para a VM.
set -euo pipefail
cd "$(dirname "$0")/.."

pnpm build
versao=$(git rev-parse --short=12 HEAD)
[[ -z $(git status --porcelain) ]] || versao="$versao-alterado"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/astro/packages"/{openclaw-plugin,openclaw-memory,openclaw-agenda,openclaw-screen,openclaw-pc,openclaw-documents,openclaw-notes,openclaw-google,openclaw-agents,openclaw-home,openclaw-improvements,openclaw-watch,openclaw-web,openclaw-models,voice} "$tmp/astro/infra/openclaw" dist
cp -r infra/host "$tmp/astro/infra/"
cp infra/openclaw/openclaw.json5 "$tmp/astro/infra/openclaw/"
cp -r packages/openclaw-plugin/{package.json,openclaw.plugin.json,dist} "$tmp/astro/packages/openclaw-plugin/"
cp -r packages/openclaw-agenda/{package.json,openclaw.plugin.json,dist} "$tmp/astro/packages/openclaw-agenda/"
cp -r packages/openclaw-screen/{package.json,openclaw.plugin.json,dist} "$tmp/astro/packages/openclaw-screen/"
cp -r packages/openclaw-pc/{package.json,openclaw.plugin.json,dist} "$tmp/astro/packages/openclaw-pc/"
cp -r packages/openclaw-documents/{package.json,openclaw.plugin.json,dist} "$tmp/astro/packages/openclaw-documents/"
cp -r packages/openclaw-notes/{package.json,openclaw.plugin.json,dist} "$tmp/astro/packages/openclaw-notes/"
cp -r packages/openclaw-google/{package.json,openclaw.plugin.json,dist} "$tmp/astro/packages/openclaw-google/"
cp -r packages/openclaw-home/{package.json,openclaw.plugin.json,dist} "$tmp/astro/packages/openclaw-home/"
cp -r packages/openclaw-improvements/{package.json,openclaw.plugin.json,dist} "$tmp/astro/packages/openclaw-improvements/"
cp -r packages/openclaw-watch/{package.json,openclaw.plugin.json,dist} "$tmp/astro/packages/openclaw-watch/"
cp -r packages/openclaw-agents/{package.json,openclaw.plugin.json,dist} "$tmp/astro/packages/openclaw-agents/"
cp -r packages/openclaw-web/{package.json,openclaw.plugin.json,dist} "$tmp/astro/packages/openclaw-web/"
cp -r packages/openclaw-models/{package.json,openclaw.plugin.json,dist} "$tmp/astro/packages/openclaw-models/"
cp -r packages/openclaw-memory/{package.json,openclaw.plugin.json,dist} packages/memory/migrations "$tmp/astro/packages/openclaw-memory/"
cp -r packages/voice/{package.json,dist,vozes} "$tmp/astro/packages/voice/"
for agente in agents/*/; do
  mkdir -p "$tmp/astro/$agente"
  cp "$agente"*.md "$tmp/astro/$agente"
done
echo "$versao" >"$tmp/astro/VERSAO"
git log -1 --format=%ct >"$tmp/astro/DATA"
tar -C "$tmp" --sort=name --owner=0 --group=0 --numeric-owner --mtime="@$(git log -1 --format=%ct)" -c astro | gzip -n >dist/astro-instalador.tar.gz
echo "dist/astro-instalador.tar.gz ($versao)"
