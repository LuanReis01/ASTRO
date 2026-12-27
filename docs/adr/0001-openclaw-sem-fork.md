# 1. OpenClaw sem fork e em versão fixa

**Estado:** aceite (2026-12-26)

## Contexto

O OpenClaw já fornece sessões, agentes, ferramentas, canais e aplicações. Publica versões quase todos os dias e a API de plugins é experimental.

## Decisão

- Usar o pacote oficial, sem o modificar, no canal `extended-stable`, com versão exata (hoje 2026.11.35).
- Não criar um motor `core/` próprio: duplicaria o Gateway.
- Concentrar todo o código que depende do OpenClaw nos pacotes `packages/openclaw-*`: a política e a memória, cada uma no seu plugin. Os outros pacotes não o importam.

## Consequências

- Atualizar é uma alteração revista, que só entra se os testes de integração passarem.
- As correções de segurança não chegam sozinhas. É preciso rever os avisos todas as semanas.
