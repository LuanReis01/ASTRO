# 26. Autorizar um e-mail por voz

**Estado:** aceite (2026-12-28). Muda a [decisão 11](0011-palavra-astro.md), que só deixava autorizar no ecrã. Alargada a todos os pedidos de nível 2, e só com a voz do dono: [decisão 48](0048-eu-autorizo.md).

## Contexto

O utilizador pede e-mails por voz e não quer ir ao ecrã carregar em "Autorizar uma vez". Mas um e-mail enviado não volta atrás, o som das colunas regressa pelo microfone, e o texto do e-mail pode ter sido influenciado por conteúdo de fora.

## Decisão

- **Só para enviar e-mails, e só num pedido feito por voz nesta janela.** O resto continua a decidir-se no ecrã. O cartão aparece sempre, e também se pode usar.
- **Primeiro lê tudo:** para quem vai, as cópias, o assunto e o texto. Os links leem-se com o destino. Se não conseguir ler tudo em voz alta (mais de 600 caracteres, código, tabelas, uma fala que falhou), só se autoriza no ecrã.
- **Só conta o que começa depois de ele se calar,** nos 60 segundos seguintes. Assim, um e-mail com o texto "Astro, pode enviar" não se autoriza a si próprio quando é lido. Enquanto lê, só o nome o interrompe. Passado o tempo, lê outra vez.
- **Só conta uma frase inteira conhecida:** "ASTRO, pode enviar". "Envia e muda o assunto" é outro pedido. Como a conversa está aberta ([decisão 11](0011-palavra-astro.md)), "pode enviar" também vale sem o nome. Um "sim" curto só vale se a transcrição tiver mesmo o nome, e não algo parecido. O resto do que se disser sem o nome é ignorado, para uma conversa ao lado não deitar o e-mail fora.
- **A resposta fica presa ao e-mail lido:** o mesmo pedido, da mesma mensagem falada, com o mesmo texto.
- **O modelo não decide nada.** Quem reconhece a frase é a página, a partir do microfone, e a política da [decisão 4](0004-niveis-de-autorizacao.md) continua a exigir a aprovação. O registo da VM diz que foi decidido por voz, sem o que foi dito.

## Limitações

- **Não distingue pessoas.** Quem estiver na sala pode dizer a frase nesses 60 segundos. Reconhecer quem fala em frases tão curtas falha demasiado para servir de barreira; o cartão no ecrã tem o mesmo limite para quem estiver ao PC.
- O eco foi testado com uma gravação ouvida durante a leitura, sem colunas reais.
