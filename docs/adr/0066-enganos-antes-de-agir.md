# 66. Enganos do modelo que se veem antes de agir

**Estado:** aceite (2027-01-01).

## Contexto

Com o Gemma verdadeiro, na VM, dois pedidos falharam de uma forma que o código consegue ver. Um e-mail ia ficar por autorizar com "[Escreva aqui o corpo da mensagem]" e "[Seu Nome]". "Cria o modo trabalho: abre o Word" abriu logo o Word, em vez de guardar a rotina.

## Decisão

- **A chamada é recusada antes da autorização, com a explicação, e o modelo tenta outra vez.** Está em `packages/policy/src/slips.ts`, e corre em todas as chamadas, a partir de `prepareCall`.
- **Espaços por preencher** num e-mail ou numa mensagem de WhatsApp: só texto entre parênteses retos, chavetas ou sinais de menor e maior, que pareça uma instrução. "[1]" e "[URGENTE]" passam. Um espaço que a própria pessoa disse também passa.
- **Guardar não é fazer.** Se as últimas palavras da pessoa pedem para criar uma rotina ou um modo, os passos no PC e em casa são recusados nessa volta, e o modelo é mandado usar `astro_home_routine`. Sem essa ferramenta, nada muda.
- **A prova com o modelo verdadeiro usa o mesmo ficheiro**, e por isso mede o que o ASTRO faria.

## Alternativas recusadas

- **Só escrever isto nas instruções:** já lá estava o essencial, e o Gemma falhou. Cada frase a mais conta em todas as mensagens.
- **Apagar os espaços e enviar o resto:** o texto podia ficar sem sentido, e ninguém o tinha escrito.

## Limites

Uma recusa custa mais uma volta ao modelo. Se ele repetir o engano, nada é enviado nem feito. Isto só recusa: nunca autoriza nada.
