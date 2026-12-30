# 4. Autorização decidida fora do modelo

**Estado:** aceite (2026-12-26) O que o dono acabou de pedir por palavras suas deixou de perguntar no nível 1, e o nível 2 também se autoriza por voz: [decisão 48](0048-eu-autorizo.md).

## Contexto

O agente lê conteúdo que pode ter instruções maliciosas. Uma instrução no prompt não chega como barreira.

## Decisão

- Cada ferramenta, ou cada ação de uma ferramenta, tem um nível definido em código. O resto é recusado.
- A decisão usa só o nome da ferramenta, a ação e a classificação. Texto nos parâmetros não a altera.
- O plugin usa uma *trusted tool policy*, que corre antes dos outros hooks e volta a avaliar parâmetros alterados. Erros bloqueiam a chamada.
- Sem registo não há ação: se a decisão não puder ser escrita, a chamada é bloqueada.
- A aprovação é sempre para uma única execução. O nível 3 pede também o PIN do dono (ver [decisão 28](0028-autorizacao-reforcada.md)).
- A configuração do OpenClaw abre só o nível 1, para que a falta do plugin não abra nada mais.

## Limitações conhecidas

- **`web_fetch` e `browser` ficam fechados.** Um URL escolhido pelo modelo pode levar dados da memória para fora. O agente de pesquisa, sem acesso à memória, é o único que abre páginas, com `astro_web_read`, que recusa endereços compostos por ele (ver [decisão 25](0025-agentes.md)).
- **`web_search` está aberto.** O texto da pesquisa segue para o fornecedor de pesquisa e pode incluir dados pessoais (ver ADR 17).
- **As aprovações expiram ao fim de 10 minutos**, o máximo do OpenClaw. As que ficam sem resposta passam para uma lista própria (decisão 28).
- **O texto de aprovação tem 512 caracteres.** Um pedido maior aparece com o aviso de que foi cortado.
- **Os testes de integração chamam as ferramentas por HTTP, sem modelo.** O percurso completo, com um modelo e uma aprovação no telemóvel, é validado na tarefa 1.5.
