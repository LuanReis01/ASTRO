---
name: nova-ferramenta
description: Acrescentar, mudar ou retirar uma ferramenta astro_* do ASTRO, ou uma ação de uma que já existe. Usar antes de escrever o código.
---

# Uma ferramenta do ASTRO

Se faltar um destes sítios, a ferramenta não aparece, é recusada, gasta quota em todos os pedidos ou deixa passar uma ação sem autorização. Vê primeiro se uma ação nova numa ferramenta que já existe não chega.

1. **Nível**, em `packages/policy/src/rules.ts`. 1 é reversível e só da pessoa, 2 sai para fora ou muda algo importante, 3 apaga ou é crítico e pede o PIN. Com várias ações, um nível por ação.
2. **Código**, no plugin a que pertence (`packages/openclaw-*/src/tools.ts`):
   - só existe para o dono (`senderIsOwner`);
   - nos níveis 2 e 3, só corre com `consumeApproval`;
   - depois de conteúdo externo, uma ação de nível 1 que muda algo pergunta (vê `before_tool_call` no plugin da agenda);
   - se der para desfazer, `keepUndo`.
3. **Contrato**, em `contracts.tools` do `openclaw.plugin.json`. Sem o nome ali, nenhuma ferramenta desse plugin aparece.
4. **Configuração**, em `tools.allow` de `infra/openclaw/openclaw.json5`. As de um só agente ficam também em `agents.entries` e recusadas no `main`.
5. **Conjunto**, em `packages/openclaw-models/src/tools.ts`: palavras que o abrem e a secção do `AGENTS.md`. Sem isto, vai em todos os pedidos e gasta a quota gratuita.
6. **Conteúdo externo**, em `CLEAN_TOOLS` de `packages/openclaw-memory/src/guard.ts`, só se nunca trouxer texto de outras pessoas. Na dúvida, fica de fora.
7. **Página**: a pergunta de autorização em `packages/openclaw-web/app/words.ts` e, se tiver um botão, `BUTTONS` em `packages/openclaw-plugin/src/methods.ts`.
8. **Instruções**, em `agents/astro/AGENTS.md`, em português do Brasil: quando usar e o que nunca dizer que fez.
9. **Testes**: a política, a função e um com o Gateway real que prove que sem autorização nada muda. Um caso em `tests/pedidos/casos.ts` com palavras que a pessoa diria.
10. **Documentos**: ADR se houve uma decisão, e `TODAY` em `packages/openclaw-improvements/src/about.ts`.

Confirma os sítios com uma ferramenta parecida: `git grep -l astro_weather`.
