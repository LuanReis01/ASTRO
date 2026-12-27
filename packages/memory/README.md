# Memória do ASTRO

Guarda factos, preferências e projetos numa base PostgreSQL do ASTRO e encontra-os por texto e por significado, em português. Não depende do OpenClaw, e ainda não está ligada a ele.

## Regras

- Cada facto tem origem (`user`, `assistant` ou `external`), data, confiança e o facto que substitui.
- O mesmo facto dito duas vezes fica guardado uma vez.
- Corrigir substitui: a versão antiga sai da pesquisa e fica no histórico.
- Uma origem mais fraca não corrige uma mais forte. O que vem da Web não altera o que o utilizador disse.
- Conteúdo externo nunca é gravado como preferência. A própria base recusa.
- Esquecer apaga da base todas as versões do facto. As cópias de segurança antigas mantêm-no até expirarem.
- Se o modelo falhar, o facto é guardado na mesma e a pesquisa continua só por texto (`mode: "text"`).

## Preparar

Requer PostgreSQL 16 ou superior com pgvector. A primeira migração cria a extensão `vector`, o que exige um administrador da base.

```bash
export ASTRO_DATABASE_URL=postgres://...
export ASTRO_MODEL_DIR=/caminho/para/o/modelo
pnpm memory download-model   # cerca de 300 MB, uma só vez
pnpm memory migrate
pnpm memory index            # só depois de mudar de modelo ou de uma falha
```

O modelo corre no próprio servidor. Os factos não saem dele para calcular o significado.

## Testar

Os testes criam bases temporárias num PostgreSQL real e apagam-nas no fim.

```bash
podman run -d --rm -p 127.0.0.1:5432:5432 -e POSTGRES_PASSWORD=teste docker.io/pgvector/pgvector:pg17
export ASTRO_TEST_DATABASE_URL=postgres://postgres:teste@127.0.0.1:5432/postgres
pnpm test:memory
pnpm test:recall             # precisa também do modelo
```

`test:recall` mede o critério da Fase 2 com os dados inventados de `eval/dataset.ts`.
