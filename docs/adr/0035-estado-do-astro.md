# 35. O ASTRO diz como está, e avisa quando algo avaria

**Estado:** aceite (2026-12-28)

## Contexto

A VM verifica tudo de minuto a minuto (ADR 6), mas o resultado só se via por SSH ou num serviço de avisos externo, que nunca chegou a ser escolhido. Uma avaria da voz ou uma conta Google recusada só se notava ao falhar um pedido.

## Decisão

- **A monitorização da VM escreve também `estado.json`:** o que está mal, desde quando, o disco, a RAM e a última cópia. Não tem nada secreto. O Gateway só o lê, e continua sem privilégios.
- **"Relatório de sistemas" responde-se sem modelo,** como as horas. É imediato, não gasta quota e funciona quando nenhuma IA responde. Não há ferramenta nova, por isso os pedidos ao modelo não crescem.
- **Junta o que só cada plugin sabe:** a conta Google recusada, os modelos que recusaram pedidos há pouco e se o PC está ligado.
- **Quando a mensagem fala de avarias, o relatório vai com ela,** para o modelo explicar em vez de adivinhar.
- **Avisa sozinho,** pelos avisos da página, quando um problema dura 5 minutos, e outra vez quando passa. Só das 8h às 22h, e o mesmo problema a ir e vir não se repete durante 6 horas.
- **O que já foi avisado fica num ficheiro,** e os dispositivos ficam também em memória, porque o que avariou pode ser a base de dados.
- **Só informa.** Reparar continua a ser com o systemd e com a monitorização. Os comandos aparecem escritos e não se dizem em voz alta.

## Alternativas

- **Uma ferramenta para o modelo:** aumentava todos os pedidos, demorava segundos e falhava justamente quando o modelo falha.
- **Dar ao ASTRO acesso ao systemd:** deixava o processo que lê a Internet mexer nos serviços da VM.

## Limitações

- **Se o Gateway ou a VM pararem, o ASTRO não consegue avisar.** Para isso continua a existir `sudo astro alertas`.
- **A conta Google só se sabe recusada quando é usada,** no mínimo no resumo da manhã.
- **Quem conseguir falar com o ASTRO consegue pedir o relatório.** Hoje só o dono consegue.
