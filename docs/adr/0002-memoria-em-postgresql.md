# 2. Memória própria em PostgreSQL com pgvector

**Estado:** aceite, por implementar na Fase 2 (2026-12-26)

## Contexto

A memória tem de pertencer ao ASTRO e sobreviver a uma troca de motor. O OpenClaw guarda a sua em ficheiros e SQLite, e aceita só um plugin de memória ativo.

## Decisão

- Guardar factos, preferências, projetos e correções numa base PostgreSQL do ASTRO, com pgvector.
- Ligar essa base ao OpenClaw através de um plugin de memória.
- Manter o estado interno do OpenClaw em SQLite.
- Guardar a origem de cada facto. Conteúdo externo nunca é gravado como instrução do utilizador.

## Alternativa

Se o plugin se revelar instável, manter a memória nativa e expor a do ASTRO por MCP.

## Consequências

Até à Fase 2, o OpenClaw usa a memória nativa (`memory-core`), que será migrada ou descartada.
