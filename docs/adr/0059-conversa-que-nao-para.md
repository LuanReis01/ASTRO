# 59. Uma conversa que não para à espera do trabalho

**Estado:** aceite (2026-12-30). Muda o fim da conversa da [decisão 11](0011-palavra-astro.md) e a hora dos avisos da [decisão 13](0013-avisos.md). Usa a fila da [decisão 50](0050-trabalhos-longos.md).

## Contexto

O dono quer falar com o ASTRO como o El Gato fala com o Claude: pede uma coisa demorada, continua a conversar, corrige a meio e ouve o resultado quando fica pronto. O ASTRO ficava calado até acabar uma pesquisa, só dava as notícias depois de a conversa acabar, e fechava-a com 10 segundos de silêncio. O dono escolheu mudar só a conversa: a personalidade fica como está, e as frases para encher continuam proibidas.

## Decisão

- **Por voz, o que passa por um agente fica em segundo plano**: pesquisa, documentos, debate, plano e programas. A ferramenta responde logo, e o ASTRO diz numa frase o que ficou a fazer. É o Gateway que sabe que o pedido foi falado, e não o modelo. Um pedido escrito espera pela resposta inteira, como antes.
- **A mesma fila dos trabalhos longos**, com `kind: errand` (migração 0030). Por isso resistem a um reinício, veem-se em **Tarefas** e param-se da mesma maneira. Correm dois de cada vez, com mais quatro à espera, e não esperam pelos trabalhos longos nem os atrasam.
- **O agente escreve a conclusão numa primeira linha própria**, e é essa que se ouve. O relatório fica na conversa. No ecrã bloqueado aparece só que acabou.
- **As notícias dizem-se na primeira pausa.** Chegam às páginas abertas pelo Gateway e pela notificação, com o mesmo `id`, e ouvem-se uma vez.
- **"Como vai isso?" e "para com isso" não passam pelo modelo**, se vierem da página do dono e houver algo a decorrer. O que se responde é o que está na fila. Com vários a decorrer, pergunta qual é para parar. Uma correção ("só até 200 euros") passa pelo modelo, que a acrescenta ao trabalho: um pedido curto recomeça com ela.
- **"Para tudo" continua a ser a paragem de emergência.**
- **A conversa fica aberta** até uma despedida, ou "para" e "chega" com o ASTRO calado e sem resposta a meio. Acaba também depois de três frases seguidas que ele achou que não eram para ele, com dois toques a descer: é a televisão ou uma chamada. Continua a ouvir-se só a voz de quem chamou.
- Uma decisão por tomar continua a esperar um minuto, e quem disse só o nome tem 10 segundos para pedir.
- **A página atualiza-se com a conversa aberta** se ninguém falar há dois minutos. Senão, nunca se atualizava.

## Limitações

- Com a conversa aberta, tudo o que a pessoa disser perto do microfone é transcrito na VM e pode chegar ao modelo, até três vezes seguidas. Quem não quiser isso diz "chega".
- Uma resposta demorada do próprio Claude, sem agente, não passa para segundo plano. "Como vai isso?" tem resposta, mas um pedido novo ainda a substitui.
- Uma correção a um pedido curto deita fora o que o agente já tinha feito.
- Voltar a uma versão anterior com um pedido por acabar faz essa versão tratá-lo como uma pesquisa.
- Os testes usam o OpenClaw real com modelos e voz simulados. Falta ouvir na VM se o Gemma anuncia o trabalho numa frase só.
