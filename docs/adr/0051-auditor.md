# 51. Um auditor à parte, e um debate a pedido

**Estado:** aceite (2026-12-30)

## Contexto

Nos [trabalhos longos](0050-trabalhos-longos.md), quem planeava também dizia se estava feito. O dono pediu um auditor independente de quem executa, prova antes de dar algo por concluído, e um crítico, um defensor e um juiz só para decisões importantes.

## Decisão

- **Agente novo, `auditor`, sem ferramentas.** Corre numa conversa própria, sem as instruções de quem planeou e sem saber porque é que se fez assim.
- **Confere o resultado já escrito, contra provas que o código junta:** até cinco páginas citadas, abertas outra vez nesse momento; o que o programa escreveu, tal e qual; o relatório de cada etapa. Não escolhe endereços: só se abrem páginas que uma pesquisa já tinha aberto.
- **O que ele diz tem consequência.** Pode mandar corrigir o texto ou pedir até três etapas, uma única vez. O que ficar por resolver vai escrito no fim do resultado, à vista do dono.
- **Na dúvida, não está cumprido:** um parecer que não se percebe, ou um "sim" com problemas na lista, conta como "não".
- **Se o auditor não responder**, tenta-se mais duas vezes em cerca de vinte minutos e entrega-se com o aviso de que não foi conferido. Quem pede para acabar já também não espera por ele.
- **`astro_agent_debate`**, só quando o dono o pede: o crítico e o defensor trabalham ao mesmo tempo sem se verem, e o juiz lê os dois. São três respostas do Claude, por isso não corre sozinho. Quem decide é o dono.

## Limitações

- É outro agente, mas o mesmo modelo: pode ter os mesmos pontos cegos. Um modelo diferente e melhor não é gratuito.
- Dos documentos, o auditor vê o que o agente de documentos disse, e não o original. Uma leitura errada pode passar.
- O debate não pesquisa: usa os fatos que o ASTRO lhe der.
- As pesquisas longas continuam com a verificação delas, em que o código confirma cada citação na página.
- Os testes usam o OpenClaw real com respostas simuladas. Se o auditor apanha erros verdadeiros, só se vê na VM.
