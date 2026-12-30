# 42. Respostas que já estão prontas

**Estado:** aceite (2026-12-29)

## Contexto

As perguntas que o utilizador mais repete, sobre o tempo, a agenda e as notícias, demoravam como as outras: o modelo pedia os dados, esperava e só então respondia. Nas duas primeiras limitava-se a repetir números que o ASTRO já podia ter.

## Decisão

- **O tempo e a agenda respondem-se sem o modelo quando a pergunta é só isso:** "vai chover amanhã?", "como está o tempo?", "o que eu tenho na sexta?", "qual é a minha agenda?". "E amanhã?" continua a pergunta anterior. Entre a meia-noite e as 4h, "amanhã" fica para o modelo, porque pode querer dizer o dia que já começou. É o que já se fazia com as horas e com as luzes.
- **Qualquer outra coisa na frase vai para o modelo:** outra cidade, uma parte do dia, dois pedidos, ou um dia que se possa entender de duas maneiras, como "na segunda" dito a uma segunda.
- **Só ao dono.** O OpenClaw não diz quem escreveu a quem responde sem o modelo. A página, que tem acesso total, marca cada pedido curto antes de o enviar (`astro.mine`), como já fazia com a casa.
- **"Moro em Braga" fica guardado sem o modelo** (30 de dezembro). O Gemma verdadeiro respondeu "Olá! Como posso ajudar?" três vezes em três e não guardou nada. Agora a cidade procura-se primeiro no país da pessoa, só se aceita com o mesmo nome, e o ASTRO diz o que guardou. "Mudei para o Porto" também. A cidade guardada vai com as perguntas que falam de casa, da cidade ou do que há perto. Uma frase que diga mais alguma coisa vai para o modelo, e aí um cumprimento em resposta a quem não cumprimentou é devolvido uma vez ao modelo.
- **O modelo fica a saber** do que se respondeu sem ele, uma vez, para não repetir a resposta.
- **O calendário de hoje e de amanhã está sempre lido.** Renova-se de dois em dois minutos, a partir das 6h, e deita-se fora quando o ASTRO cria um evento. Se uma pergunta mais aberta falar de compromissos, os dois dias já vão com ela. O que outra pessoa escreveu continua a marcar a conversa como tendo lido conteúdo externo.
- **As notícias dos temas seguidos e as principais do dia estão sempre lidas** entre as 7h e a meia-noite, de 20 em 20 minutos. Continuam a ser contadas pelo modelo: ler títulos em voz alta seria pior.
- **Nada disto gasta a quota dos modelos,** e poupa a das perguntas que deixam de lá chegar.

## Medições

Três conversas faladas iguais na versão anterior e nesta, com a página, a transcrição, a voz e o OpenClaw reais, e um modelo a fingir que demora 0,9 s por volta. Do fim da fala ao início da resposta, a mediana no computador dos testes:

| Pergunta | Antes | Agora |
| --- | --- | --- |
| "O que eu tenho hoje?" | 4,2 s | 1,6 s |
| "Vai chover hoje?" | 3,1 s | 1,8 s |
| "E amanhã?" | 2,7 s | 1,5 s |
| Perguntas que precisam do modelo | 3,1 a 3,5 s | 3,3 s |

O que precisa do modelo não ficou mais rápido. Falta medir na VM.

## Limitações

- Um evento criado noutro sítio pode demorar até três minutos a aparecer.
- As respostas sem o modelo são sempre iguais e sem humor.
- A previsão precisa de uma cidade guardada ("Moro em Lisboa") e com menos de hora e meia. Sem isso, responde o modelo.
