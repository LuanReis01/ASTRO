# 12. Agenda própria para lembretes e tarefas

**Estado:** aceite (2026-12-27)

## Contexto

O dono quer dizer "lembra-me às 18h" ou "todos os dias às 8h faz isto", e receber um resumo na primeira conversa do dia. O OpenClaw tem um agendador, mas a sua ferramenta também aceita comandos da consola, scripts e endereços externos, e guarda tudo fora da base que o ASTRO copia e muda de VM.

## Decisão

- **Plugin `astro-agenda`**, com três ferramentas estreitas: marcar, ver e cancelar. O agendador do OpenClaw continua fechado.
- **Os dados ficam em PostgreSQL**, no esquema da memória. Entram nas cópias de segurança e na mudança de VM sem mais nada.
- **Guarda-se a hora local e o fuso.** "Às 8h" continua a ser às 8h quando a hora muda. O fuso está em `agents.defaults.userTimezone`.
- **Um lembrete não chama nenhum modelo.** O plugin escreve o aviso na conversa onde foi pedido, sem gastar os limites gratuitos.
- **Uma tarefa corre numa conversa à parte**, com o que a memória sabe e a agenda do dia, e entrega o resultado na conversa onde foi pedida. Só pode consultar: não guarda, não marca, não cancela e não envia nada.
- **Depois de ler conteúdo externo, marcar ou cancelar pede aprovação.** Uma tarefa age mais tarde em nome do dono, e um texto malicioso podia marcá-la. Se o resultado de uma tarefa passou por conteúdo externo, a conversa que o recebe fica marcada como tal.
- **Um lembrete com as palavras que a pessoa acabou de dizer não volta a perguntar (2026-12-29)**, mesmo depois de conteúdo externo. As notícias e as pesquisas marcam a conversa, e depois delas cada lembrete pedia um clique. Um lembrete só a avisa a ela, e desfaz-se. Uma tarefa, que o ASTRO faria sozinho, continua a perguntar.
- **Se a conversa foi apagada, o aviso fica na mais recente que exista (2026-12-30).** Vale para lembretes, tarefas, e-mails, compromissos, notícias, vigias, pesquisas longas e melhorias: todos escrevem por `postNotice`. Não contam as conversas de agentes, de testes no terminal, arquivadas ou privadas.
- **O resumo da manhã vai com a primeira mensagem do dia**, que começa às 4h, e não gasta um pedido a mais. Sem nada marcado, não há resumo.
- **O modelo recebe as horas em cada mensagem.** O OpenClaw só lhe diz a data, e "daqui a 20 minutos" falhava.
- **Se o ASTRO esteve parado**, cada entrada avisa uma vez ao voltar e diz para quando era.
- **Perguntar só pelos compromissos de um dia responde-se sem o modelo (2026-12-29):** [ADR 42](0042-respostas-prontas.md).

## Limitações

- O intervalo mais curto que se repete é um dia. Há um máximo de 200 lembretes e 20 tarefas ativos, porque cada tarefa gasta pedidos aos modelos.
- Um aviso pode chegar até 10 segundos depois da hora.
- O resumo fala da agenda do ASTRO. O Google Calendar entra quando estiver ligado ([ADR 21](0021-google.md)). O tempo e o e-mail ainda não entram.
- Com a página fechada, o aviso chega pelos [avisos do navegador](0013-avisos.md), se estiverem ligados.
