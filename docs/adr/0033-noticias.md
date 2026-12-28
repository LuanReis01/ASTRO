# 33. Notícias dos temas escolhidos

**Estado:** aceite (2026-12-28)

## Contexto

O dono quer notícias dos temas que escolher, na parte da manhã, sem pagar nada.

## Decisão

- **RSS, sem modelo.** Cada tema procura-se no feed do Google Notícias para Portugal, gratuito, sem conta e para uso pessoal. Também serve o feed de um site que a pessoa indique.
- **Todas as manhãs, entre as 6h30 e o meio-dia**, os três primeiros títulos do último dia de cada tema ficam na conversa, com a fonte e a ligação. Até 8 temas. Não toca no telemóvel.
- **Os títulos são texto de estranhos.** Por isso aparecem como aviso, e o modelo só sabe quantos são e de que temas. Se a pessoa perguntar o que dizem, `astro_news` lê-os e a conversa passa a contar como tendo lido conteúdo externo. Assim, o resumo da manhã não obriga a mais autorizações durante o dia.
- **O tema sai para o Google.** Sem perguntar, só segue um que a pessoa acabou de escrever, numa conversa que não leu conteúdo externo. O resto mostra-se antes, como nas [vigias](0029-tempo-e-vigias.md).
- **Lê-se logo ao juntar o tema**, para não prometer uma fonte que não responde.

## Alternativas

- **Um modelo a resumir as notícias:** gastava do plano todos os dias. Fica para quando a pessoa pergunta.
- **APIs de notícias:** pedem conta e têm limites pequenos.

## Limitações

- O formato vem de exemplos: o Google Notícias não se alcança do ambiente de testes, e a primeira leitura a sério é na VM.
- As ligações passam pelo Google Notícias antes de chegarem ao jornal.
- Só se veem os títulos, não os artigos.
