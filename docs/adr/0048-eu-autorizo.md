# 48. "Eu autorizo", e fazer logo o que o dono pede

**Estado:** aceite (2026-12-30). Muda as decisões [4](0004-niveis-de-autorizacao.md), [26](0026-autorizar-por-voz.md), [28](0028-autorizacao-reforcada.md) e [35](0035-desfazer.md).

## Contexto

No primeiro teste a sério por voz, o dono pediu para não ter "o tempo inteiro que ficar aceitando as coisas", para dizer "eu autorizo" ou "eu recuso" em vez de carregar, e para gravar a voz dele. Recusou só que se usem os dados bancários. No mesmo teste, "eu autorizo" contou como um pedido novo e deitou fora o que estava à espera, "tem algo para eu autorizar?" teve um "não" errado do modelo, e guardar uma preferência pediu um clique só porque a conversa já tinha lido uma notícia.

## Decisão

**O que ele acabou de pedir faz-se logo.** Uma conversa que já leu conteúdo de fora perguntava antes de qualquer mudança simples. Agora não pergunta se houver prova de que o pedido é dele (`packages/policy/src/asked.ts`):

- a volta começou com uma mensagem dele, com uma ordem, e nesta volta ainda não se leu nada de fora;
- os números, os endereços e os nomes do que se vai fazer foram ditos por ele, tal como boa parte das outras palavras, e um "não" não se perdeu pelo caminho.

Quem conta são as palavras dele, e não o que o modelo diz delas. Falhando uma, pergunta-se como antes. Mudar a hora de um compromisso entra nesta regra; cancelá-lo, enviar um e-mail e o resto do nível 2 perguntam sempre.

**Guardar na memória nunca pergunta.** Sem aquela prova, o facto fica marcado como vindo de fora e nunca como preferência. "Desfaz isso" retira-o. Corrigir um facto ou aprender um procedimento em nome dele continua a pedir a prova ou a autorização.

**Números de conta e de cartão são recusados** em qualquer ferramenta: um IBAN ou um cartão com os dígitos de controlo certos (`bank.ts`). Não há autorização que o permita.

**"Eu autorizo" e "eu recuso" valem para todo o nível 2**, com as regras da decisão 26: lê-se tudo antes, e só conta o que começa depois de o ASTRO se calar, nos 60 segundos seguintes.

- O que não se percebe de ouvido (comprido, código, listas) decide-se no ecrã. O nível 3 pede sempre o PIN.
- Uma autorização falada que não conta fica no registo, sem o que foi dito: `cedo`, se ele ainda estava a ler o pedido, ou `so-na-tela`, se o pedido não se pode ler em voz alta. No teste de 30 de dezembro ouviu-se uma frase do tamanho de "ASTRO, eu autorizo" com um e-mail à espera, e nada no registo dizia porque não valeu. O destinatário era "me", que não é um endereço, por isso o e-mail não se podia ler e só se decidia no ecrã.
- "Tem algo para eu autorizar?" é respondido pela página, sem o modelo. Lê um pedido de cada vez, e a resposta só vale para esse.
- "Eu autorizo" sem nada lido não interrompe nada: lê o que estiver à espera, ou diz que não há.
- Os pedidos das conversas de teste não entram na lista nem se leem.

**Autorizar por voz exige a voz do dono.** Em Segurança, "Gravar a minha voz" pede seis frases, depois de explicar o que fica guardado. A VM compara-as com o modelo que já distingue quem fala numa conversa (CAM++) e fica só com a média, em números, num ficheiro que só o serviço lê (`voz-que-autoriza.json`). As gravações não se guardam. Sem voz gravada, ou à segunda vez que não a reconhece, decide-se no ecrã. Recusar não exige a voz.

## Quanto se acerta

Medido com o Common Voice em português: 269 pessoas, frases de duas ou três palavras com cerca de 1,1 segundos, seis para conhecer a voz.

| Semelhança exigida | Outra pessoa passa | O dono é recusado |
| --- | --- | --- |
| 0,43 | 2,0% | 3,0% |
| **0,47** | **1,0%** | **4,8%** |
| 0,52 | 0,3% | 9,7% |

Tirar o silêncio à volta da frase e juntar sempre o mesmo foi o que mais ajudou.

## Limitações

- **Uma gravação do dono, ou uma boa imitação, passa.** Por isso o nível 3 continua com o PIN.
- Não foi medido com a voz dele nem com o microfone do iPhone. O registo da VM diz a semelhança de cada tentativa, só o número, para se poder afinar.
- Quem tiver a página aberta e desbloqueada pode gravar outra voz, tal como já podia carregar em "Autorizar".
- Enviar um e-mail por voz funcionava sem gravação nenhuma. Agora precisa dela.
