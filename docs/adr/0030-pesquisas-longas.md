# 30. Pesquisas longas em segundo plano

**Estado:** aceite (2026-12-28). A ferramenta passou a chamar-se `astro_long` e o motor serve também [trabalhos com vários agentes](0050-trabalhos-longos.md). O que cada uma pode gastar do Claude, e quando espera: [decisão 49](0049-gasto-do-pro.md).

## Contexto

O agente de pesquisa ([decisão 25](0025-agentes.md)) tem 5 minutos, e quem pergunta fica à espera. O dono quer pedir uma investigação de 15 minutos ou mais, continuar a conversar e receber o resultado. A ideia vem do [Mark-LVIII](https://github.com/FatihMakes/Mark-LVIII), sem código dele, cuja licença não permite uso comercial.

## Decisão

- **Uma ferramenta própria:** começar, ver, ler, acrescentar um pedido, acabar já e parar.
- **Por etapas, comandadas pelo código:** planear as perguntas, investigar uma de cada vez, rever o que falta (até duas vezes) e escrever. Cada etapa é um trabalho do mesmo agente de pesquisa, com os mesmos limites e proteções. Só pode ir à Internet quando investiga.
- **As citações conferem-se em código.** Cada descoberta traz a página e as palavras exatas, que se procuram no texto que se leu. O que lá não estiver segue marcado como não confirmado.
- **As fontes são numeradas pelo código.** O modelo só escreve [2]. Um número que não existe passa a [?], e os endereços que ele escreva são retirados.
- **Cada etapa fica guardada** na base de dados (migração 0020). Um reinício continua de onde estava.
- **Com o plano Pro esgotado, espera e tenta de novo**, durante umas seis horas. Se não conseguir escrever o relatório, entrega a lista do que descobriu.
- **De 5 a 60 minutos, uma de cada vez**, até cinco na fila. O tempo é o que se trabalha, sem contar as esperas.
- **O relatório entra na conversa onde foi pedido**, com um aviso no telemóvel e no PC. O ASTRO fica a conhecê-lo na mensagem seguinte, e a conversa passa a contar como tendo lido conteúdo externo.

## Limitações

- **Confirmar a citação não confirma a conclusão:** prova que a página diz aquilo, não que tenha razão nem que o agente a percebeu bem.
- Pode passar uns minutos do tempo pedido, para acabar a pergunta em curso e escrever.
- Gasta mais do plano Pro do que uma pesquisa normal. O registo passou a dizer quanto; falta vê-lo na VM.
- Cada pergunta começa uma conversa nova: não vê as páginas que as outras leram, só o pedido.
- Os testes usam modelos e páginas simulados. A qualidade dos relatórios só se vê na VM.
