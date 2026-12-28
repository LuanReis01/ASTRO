# 32. Notar pedidos repetidos e propor uma rotina

**Estado:** aceite (2026-12-28)

## Contexto

O dono quer que o ASTRO repare no que ele pede muitas vezes e ofereça fazê-lo sozinho. O OpenJarvis procura sequências repetidas no registo das ferramentas e cria competências sem perguntar.

## Decisão

- **Só se conta.** Os pedidos curtos do dono (até 200 caracteres) ficam 28 dias na base de dados, com a hora. Nada disto passa por um modelo nem sai da VM.
- **Formas diferentes do mesmo pedido** juntam-se tirando acentos, palavras pequenas e terminações: "apaga a luz" e "ASTRO, pode apagar a luz?" são o mesmo. "Apaga a luz da sala" é outro.
- **Três dias diferentes fazem um hábito.** Os pedidos feitos com menos de cinco minutos de diferença, também em três dias, entram na mesma proposta. Só se diz uma hora se for a mesma em pelo menos três quartos dos dias, com 45 minutos de folga.
- **O ASTRO propõe, a pessoa decide.** O modelo recebe a contagem na resposta seguinte e oferece uma rotina da casa, uma tarefa agendada ou um [procedimento](0016-procedimentos.md), com as ferramentas que já tinha e as autorizações do costume.
- **Não insiste:** uma proposta por dia, e cada pedido uma só vez.
- **As ordens que não passam pelo modelo** (acender a luz) contam-se no plugin da casa.
- **Não se guardam** pedidos com senhas, códigos ou endereços. "Esquece isso" apaga também os pedidos guardados. Do que já se propôs fica só um resumo que não se lê.

## Limitações

- Não percebe sinónimos: "apaga a luz" e "deixa isto às escuras" contam em separado.
- Uma proposta que o modelo decida não fazer não volta.
