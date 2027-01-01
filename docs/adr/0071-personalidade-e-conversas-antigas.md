# 71. A maneira de falar e as conversas antigas

**Estado:** aceite (2027-01-01)

## Contexto

O dono pediu um ASTRO calmo, seguro e inteligente, com humor subtil e ironia ocasional. E faltavam três coisas à memória: saber do que se falou numa conversa, dar por duas memórias que se contradizem e procurar na página pelo que foi dito.

## Decisão

- **A maneira de falar fica em `SOUL.md`,** para todos os modelos. Ironia seca quando ele conversa por conversar, rara nos pedidos, nenhuma em assuntos sérios, urgentes ou que correram mal. Continuam o "senhor" e o português do Brasil, e continuam de fora as frases de enchimento e as ofertas de ajuda no fim.
- **Os dois exemplos de tom são de situações improváveis.** Com exemplos do dia a dia, o Gemma respondia com eles, palavra por palavra.
- **Um conjunto fixo de conversas,** em `tests/personalidade`, mostra como um modelo de verdade responde e acusa frases repetidas, ofertas de ajuda e exemplos copiados. A graça e o tom são lidos por alguém.
- **Um resumo por conversa,** em `memory.talks`, pedido na revisão que já se fazia ([ADR 15](0015-rever-a-conversa.md)): nenhum pedido a mais. Tem uma ou duas frases, só do que ele disse, sem segredos, e fica um ano. Sai na cópia e na exportação.
- **Os resumos acham-se com `astro_memory_search`,** que já existia, e veem-se e apagam-se na página, em **Memória**.
- **Uma contradição nunca se resolve sozinha.** A revisão aponta a memória e cita o que ele disse, e o código confirma as duas coisas. Fica em `memory.doubts`, e na conversa seguinte o ASTRO pergunta uma vez qual vale. Só a resposta dele muda a memória.
- **Esquecer um facto apaga também os resumos com palavras dele.** Na dúvida, apaga-se um resumo a mais.
- **A procura da página** vê os títulos e, pelo `sessions.search` do OpenClaw, o que foi dito.
- **O pedido ao modelo gratuito encolheu** para isto caber: as regras da voz só vão quando a conversa é falada, e a linha com a máquina e as pastas em que o ASTRO corre já não vai colada às palavras dele.

## Alternativas

- **Frases feitas, escolhidas pelo código:** repetiam-se ao fim de uma semana e não tinham que ver com a conversa.
- **Corrigir a memória sem perguntar:** uma brincadeira ou um engano da transcrição apagava um facto certo.
- **Resumir com um pedido próprio:** gastava a quota gratuita para o mesmo texto.

## Limitações

- As conversas muito curtas, que a revisão já saltava, não têm resumo. As anteriores a esta versão também não.
- Um modelo pequeno pode não dar por uma contradição, ou falhar a graça.
- O resumo não diz o que o ASTRO respondeu, porque a revisão só vê as palavras dele.
