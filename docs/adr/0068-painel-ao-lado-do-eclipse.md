# 68. O painel ao lado do Eclipse

**Estado:** aceite (2027-01-01)

## Contexto

Desde o PR 57, a página abre só com o Eclipse, e o que está escrito fica em **Conversas**. O dono pediu depois barra lateral, widgets, agenda, tarefas, avisos, histórico e o estado da voz à vista, sem mudar a logo. Perguntou-se-lhe o que acontecia ao Eclipse, e escolheu: o Eclipse fica na conversa, com um painel ao lado que pode ser o ecrã inicial.

## Decisão

- **O ecrã só com o Eclipse não muda.** O painel é o que **Conversas** abre.
- **"Abrir já com o painel"** fica guardado em cada aparelho, e vem desligado.
- **Barra lateral:** em cima o que o ASTRO sabe, ao meio o histórico separado por dias, com procura a partir de sete conversas, em baixo a segurança e **Parar tudo**. Só o histórico desliza, para **Parar tudo** não sair do sítio.
- **Três quadros: agenda, tarefas e avisos.** Com 1088 px de largura ou mais, ficam por baixo do Eclipse. Em ecrãs mais estreitos são uma vista, **Hoje**. Ao lado da vista das tarefas ou do estado, o que ela já mostra não se repete.
- **Os quadros só leem o que já existe,** pelos mesmos métodos das vistas. Concluir uma tarefa passa pela política, como nas outras vistas ([ADR 44](0044-vistas-na-pagina.md)).
- **A agenda junta o Google Calendar** de hoje e de amanhã, por um método novo e só de leitura, `astro.agenda.calendar`, com o acesso do dono. O Google é lido no máximo de dois em dois minutos. Os títulos podem ser de outras pessoas: mostram-se como texto e não chegam ao modelo por aqui.
- **O estado lê-se numa palavra** por baixo do Eclipse, só com o painel aberto: "Ouvindo", "Pensando", "Falando". Um pedido escrito também conta como "Pensando".

## Alternativas

- **Um painel noutro endereço:** duas páginas para manter, e a conversa falada parava ao mudar de uma para a outra.
- **Os quadros no ecrã só com o Eclipse:** o dono quer esse ecrã vazio.
- **Arrastar e escolher quadros:** fica para quando houver mais do que três.

## Limitações

- Um compromisso mudado no Google pode demorar dois minutos a aparecer.
- A hora de cada compromisso é a da zona da VM. Num aparelho noutra zona, os lembretes aparecem na hora desse aparelho.
- No iPhone, o teste é num ecrã com o mesmo tamanho, e não no Safari.
