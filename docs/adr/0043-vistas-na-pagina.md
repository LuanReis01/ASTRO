# 43. Memória, tarefas, dispositivos e estado na página

**Estado:** aceite (2026-12-29)

## Contexto

O que o ASTRO sabe e controla só se via perguntando-lhe. Rever a memória, mudar uma tarefa ou ver porque algo falhou pede uma lista, não uma conversa. O ecrã principal é só o eclipse, por escolha do dono, e assim fica.

## Decisão

- **Quatro vistas, abertas de Conversas:** Memória, Tarefas, Dispositivos e Estado. Cada uma ocupa o lugar da conversa, que continua por baixo com o que se estava a escrever. Um pedido de autorização aparece por cima de qualquer vista.
- **Mostram os dados reais, lidos de quem os tem.** Cada plugin responde pelos seus (`astro.memory.list`, `astro.tasks.list`, `astro.agenda.list`, `astro.home.get`, `astro.status.get`), só à página do dono. A página não guarda cópia, e relê de 15 em 15 segundos enquanto está visível.
- **Um botão corre a mesma ferramenta que o modelo usaria** (`astro.act`), com o mesmo nível, o mesmo registo e o mesmo travão. Assim não há um segundo caminho para apagar ou mudar coisas, com regras próprias.
- **Carregar no botão é a autorização.** O nível 2 não volta a perguntar; cancelar um lembrete e apagar uma rotina pedem um segundo toque, contra enganos. O nível 3, como esquecer uma memória, pede o PIN, que é verificado no servidor.
- **A página só faz o que os botões fazem.** O servidor tem a lista. O que lá não está pede-se na conversa.
- **Não passa pelo modelo:** não gasta quota e responde logo.

## Limitações

- **O modelo não é avisado do que se mudou com um botão.** Na mesma conversa pode ainda falar do valor antigo, até voltar a consultar.
- **"Desfaz isso" desfaz a última mudança**, mesmo que tenha sido feita na página.
- A memória mostra os 1000 factos mais recentes, e as tarefas as 20 concluídas e as 20 deixadas de lado mais recentes.
