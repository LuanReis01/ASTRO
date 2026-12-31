# 65. Perguntar outra coisa enquanto o Claude ainda responde

**Estado:** aceite (2026-12-31). Completa a [decisão 60](0060-conversa-que-nao-para.md).

## Contexto

Quando é o próprio Claude a responder, sem agente, a resposta demorou de 3,7 a 22,6 segundos nas conversas reais do dono. Nesse tempo era preciso dizer o nome para ser ouvido, e um pedido novo deitava fora o que o Claude já tinha feito. Continuam proibidas as frases para encher, e as respostas curtas não podem ficar mais lentas.

## Decisão

- **O Claude acaba o que começou, e a pergunta nova é respondida ao lado.** O OpenClaw só responde a uma coisa de cada vez em cada conversa, por isso a pergunta vai para uma conversa à parte, com as últimas 16 mensagens da principal. É a página do dono que a envia: tem as mesmas ferramentas, autorizações e registo.
- **A resposta do Claude diz-se na primeira pausa, uma vez,** com o sinal das notícias. Se a pessoa estiver a falar quando ela chega, espera.
- **Tudo fica na mesma conversa.** O que se perguntou ao lado é escrito na principal, o modelo fica a sabê-lo, e a conversa à parte apaga-se. Uma que fique esquecida, por a página se fechar a meio, apaga-se ao fim de 10 minutos.
- **O que se leu de fora conta dos dois lados.** A marca passa da principal para a outra ao abrir, e de volta antes de o texto ser escrito. Sem a marca, não se escreve.
- **Só vale para o Claude.** O Gateway diz à página quem responde, um segundo e meio depois do envio. As respostas do modelo do dia a dia seguem como antes, e nada muda se ninguém falar.
- **Uma correção recomeça o pedido** ("só até 200 euros", "não, em libras"), juntando as duas partes. Reconhece-se pela primeira palavra.
- **"Para" e "para com isso" param o Claude. "Obrigado" acaba a conversa** e a resposta ainda se ouve.

## Alternativas

- **Copiar a conversa** (`sessions.create` com `fork`): o OpenClaw recusa enquanto houver uma resposta a meio.
- **Recomeçar o pedido em segundo plano:** gastava o plano do Claude duas vezes e demorava mais.
- **Pôr o Claude sempre em segundo plano:** perdia as ferramentas do dono e a continuação da conversa, mesmo quando ninguém o interrompe.

## Consequências

- Encontrou-se uma falha antiga: depois de uma resposta interrompida, o fim da seguinte podia trazer só `[[reply_to:…]]`, e era isso que se ouvia. A página passa a ignorar essas instruções.
- Só há um pedido demorado à espera de cada vez. Com outro a meio ao lado, um terceiro pedido substitui o segundo.
- Uma correção que comece por outra palavra é tratada como uma pergunta nova.
- Com um ficheiro por enviar, vale o pedido mais recente, como antes.
- Se a página se fechar antes de a resposta ao lado acabar, essa pergunta não fica escrita na conversa.
- Os testes usam o OpenClaw e o Claude Code reais, com modelos e voz simulados. Falta ouvir na VM.
