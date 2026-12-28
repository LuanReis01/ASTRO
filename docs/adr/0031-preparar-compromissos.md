# 31. Preparar os compromissos antes da hora

**Estado:** aceite (2026-12-28)

## Contexto

O dono quer que o ASTRO o avise antes de um compromisso e lhe lembre o que interessa: com quem é, o que se combinou e o que levar. A ideia vem do OpenJarvis.

## Decisão

- **Meia hora antes de cada compromisso com hora**, no calendário principal, o ASTRO avisa os aparelhos e escreve um resumo na conversa. Os calendários partilhados ficam de fora, porque podem ter jogos ou feriados, e os que ele recusou também.
- **O resumo junta** o convite, até 4 e-mails dos últimos 30 dias com os convidados ou o mesmo assunto, e o que a memória sabe.
- **O modelo não tem ferramentas**, e os endereços e as imagens saem do que escreve. Vê a memória ao lado de texto de estranhos, e um endereço mostrado na conversa podia levar dados para fora.
- **O aviso não depende do resumo.** Se o modelo ou o Gmail falharem, chega na mesma o título, a hora e o local.
- **O resumo só se lê.** Em voz alta e no ecrã bloqueado aparecem apenas o título, a hora e o local.
- **Cada compromisso avisa uma vez.** Se mudar de hora, volta a avisar.
- **Usa o mesmo modelo da [triagem](0030-triagem-do-email.md)**, um pedido por compromisso.

## Limitações

- Um compromisso marcado a menos de meia hora avisa logo a seguir, com menos tempo.
- Meia hora é igual para todos: não conta com o caminho até lá.
- A conversa não vê o resumo: se ele perguntar mais, o ASTRO vai procurar outra vez.
