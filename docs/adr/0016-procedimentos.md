# 16. Procedimentos que o dono ensina

**Estado:** aceite (2026-12-27). Alargado pela [decisão 52](0052-skills.md).

## Contexto

O dono quer dizer "lembra-te de como se faz isto" e, mais tarde, pedir o mesmo sem explicar outra vez. Os factos da memória são frases curtas e só aparecem quando a pesquisa os encontra, o que não serve para uma lista de passos.

## Decisão

- **Uma tabela à parte**, com nome, quando usar e passos. Um nome que já existe troca os passos.
- **O modelo recebe em cada mensagem a lista dos nomes**, e lê os passos só quando precisa. Se a mensagem disser o nome, os passos vão logo, para poupar um pedido. São no máximo 50.
- **Uma tarefa agendada que diga o nome também recebe os passos.** "Todas as sextas às 17h faz o relatório da semana" funciona.
- **Um procedimento é texto e não autoriza nada.** Cada ação continua a pedir a aprovação que pediria.
- **Depois de ler conteúdo externo, aprender pede aprovação**, porque um texto malicioso podia ensinar um passo que ficava para sempre. Esquecer pede sempre.
- **Não se usam as "skills" do OpenClaw.** São ficheiros, que obrigavam a abrir a escrita em disco ao modelo, e ficavam fora da memória.

## Limitações

- O ASTRO só faz os passos para os quais tem ferramentas. Hoje, isso é sobretudo escrever, consultar, recordar e marcar.
- Ao trocar os passos, a versão antiga recupera-se com "desfaz isso" durante uma hora. Depois, só fica na conversa em que se trocou.
