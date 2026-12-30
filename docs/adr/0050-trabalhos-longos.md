# 50. Trabalhos longos com vários agentes

**Estado:** aceite (2026-12-30). Alarga as [pesquisas longas](0030-pesquisas-longas.md); os limites de gasto são os da [decisão 49](0049-gasto-do-pro.md).

## Contexto

O dono quer entregar ao ASTRO um pedido com várias partes, como "prepara um dossiê com preços, contas e recomendação", e receber o resultado sem ficar à espera. O pedido dele pede persistência, retoma, pausa, limites e um registo das decisões, e proíbe um agente que "nunca para". As pesquisas longas já tinham a fila, a retoma e os limites, mas só sabiam pesquisar.

## Decisão

- **Um só motor e uma só fila.** `astro_research_long` passa a chamar-se `astro_long`, com `kind: research` (como antes) ou `kind: work`. A tabela é a mesma (migração 0026).
- **O código manda, os agentes respondem.** Planear, fazer uma etapa de cada vez, verificar e escrever. Cada etapa vai para um agente que já existe: pesquisa, documentos ou programação. O agente novo, `coordenacao`, planeia, verifica e escreve, e não tem ferramenta nenhuma.
- **Só prepara.** Nenhum destes agentes envia, marca, compra, apaga nem mexe no PC ou na casa. Por isso não precisa de autorizações a meio.
- **A prova é do código, não do agente.** Uma pesquisa sem páginas abertas falhou, e um programa que não correu também, digam o que disserem. O resultado termina com a lista das etapas, o que cada uma provou e se o critério foi cumprido.
- **Critério de conclusão.** É o que o dono disser ou, sem isso, o que o plano propuser. Uma verificação que não se percebe conta como "não cumprido".
- **Limites:** 5 a 60 minutos de trabalho, até 8 etapas no plano e 12 ao todo, uma única volta extra depois da verificação, 2,5 milhões de tokens equivalentes, um trabalho de cada vez e cinco na fila.
- **Pausar, continuar, acabar já e parar**, na conversa ou em **Tarefas**, na página. Pausar solta a vez ao seguinte.
- **Registo do que se decidiu e fez**, com a hora, à vista na página. Fica na base de dados e não no registo do serviço.
- **O que se leu nos documentos do dono não chega ao agente que pesquisa na Internet.** Uma página maliciosa podia pedir que saísse no texto de uma pesquisa. Pela mesma razão, com documentos, a verificação não acrescenta pesquisas.

## Limitações

- Com documentos, as pesquisas têm de estar no plano inicial, que só conhece os nomes deles. "Lê o contrato e procura a lei de cada cláusula" fica incompleto, e o resultado di-lo.
- Quem verifica é o mesmo agente que planeou. Um auditor à parte é o passo seguinte.
- Cada programa fica guardado com o nome do trabalho e o número da etapa. Não se limpam sozinhos.
- Voltar a uma versão anterior com um trabalho por acabar faz essa versão tratá-lo como uma pesquisa.
- Os testes usam o OpenClaw real com modelos e páginas simulados. A qualidade dos planos e o gasto só se veem na VM.
