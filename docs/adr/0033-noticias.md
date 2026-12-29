# 33. Notícias dos temas escolhidos

**Estado:** aceite (2026-12-28)

## Contexto

O dono quer notícias dos temas que escolher, na parte da manhã, sem pagar nada.

## Decisão

- **RSS, sem modelo.** Cada tema procura-se no feed do Google Notícias para Portugal, gratuito, sem conta e para uso pessoal. Também serve o feed de um site que a pessoa indique.
- **Todas as manhãs, entre as 6h30 e o meio-dia**, os três primeiros títulos do último dia de cada tema ficam na conversa, com a fonte e a ligação. Até 8 temas. Não toca no telemóvel.
- **Os títulos são texto de estranhos.** Por isso aparecem como aviso, e o modelo só sabe quantos são e de que temas. Quando a pessoa as pede, `astro_news` lê-os e a conversa passa a contar como tendo lido conteúdo externo. Assim, o resumo da manhã não obriga a mais autorizações durante o dia.
- **O tema sai para o Google.** Sem perguntar, só segue um que a pessoa disse nas últimas mensagens. O resto, e qualquer endereço numa conversa que leu conteúdo externo, mostra-se antes, como nas [vigias](0029-tempo-e-vigias.md). Para ler, cada palavra do tema tem de ser dela.
- **Pedir notícias dá as notícias (2026-12-28).** "Me atualize sobre X" ou "quero notícias de X" lê as de agora enquanto a resposta se prepara, e o modelo responde à primeira volta. Antes, "quero notícias de X" só seguia o tema, e um tema por seguir dava erro. Sem tema, vêm os que ela segue ou as principais do dia. Seguir fica para "segue X", "quero acompanhar X" ou "todo dia", e também conta logo as de agora.
- **O ASTRO só diz de que jornal é uma notícia se lho perguntarem (2026-12-29).** O modelo trocou os jornais duas vezes. O nome passou a ir no próprio título. Nas notícias da manhã, que não passam pelo modelo, a fonte continua à vista.
- **Lê-se logo ao juntar o tema**, para não prometer uma fonte que não responde.
- **As notícias dos temas seguidos ficam lidas de avanço (2026-12-29):** [ADR 42](0042-respostas-prontas.md).

## Alternativas

- **Um modelo a resumir as notícias:** gastava do plano todos os dias. Fica para quando a pessoa pergunta.
- **APIs de notícias:** pedem conta e têm limites pequenos.

## Limitações

- O formato vem de exemplos: o Google Notícias não se alcança do ambiente de testes, e a primeira leitura a sério é na VM.
- As ligações passam pelo Google Notícias antes de chegarem ao jornal.
- Só se veem os títulos, não os artigos.
