# 49. Quanto o ASTRO gasta do Claude Pro, e quando para

**Estado:** aceite (2026-12-30)

## Contexto

O Claude Pro é um só para tudo: o ASTRO, as conversas do dono no Claude e o trabalho neste projeto. Já parou duas vezes num dia. O dono aprovou que o ASTRO faça trabalhos mais longos sozinho, e antes disso é preciso saber quanto gasta cada um e garantir que nunca o deixa sem Claude. O orçamento é de 0 euros.

## Decisão

**Ler o plano pelo próprio Claude Code.** Depois de cada resposta, o programa oficial diz a percentagem usada da janela de 5 horas e da semana, e quando recomeçam. O ASTRO faz-lhe uma pergunta mínima ao modelo mais leve e lê só isso. Não toca na sessão nem nas credenciais. Cada leitura gastou aqui cerca de 1 400 tokens e meio segundo.

- Só se lê depois de o ASTRO usar o Claude ou antes de um passo em segundo plano, e no máximo de 10 em 10 minutos. Uma leitura por iniciativa própria podia começar uma janela de 5 horas à toa.
- Perto do limite não se volta a ler até a janela recomeçar.

**Registar o gasto de cada resposta.** Vem do evento de diagnóstico `model.call.completed` do OpenClaw (ou `model.call.error`, nas interrompidas). O `llm_output`, que parecia o sítio certo, traz do Claude Code só a última chamada, com a saída por contar: num trabalho com duas voltas dava menos de metade. O registo do serviço diz o tipo de trabalho e os tokens, nunca o que se perguntou.

Para comparar trabalhos, tudo se converte em tokens de entrada, com as proporções dos preços da Anthropic: saída 5, cache escrita 2, cache lida 0,1. É uma medida para comparar, não a conta que a Anthropic faz ao plano, que não é pública.

**O trabalho em segundo plano para antes de fazer falta ao dono:**

| Limite | Valor | O que acontece |
| --- | --- | --- |
| Janela de 5 horas | 75% | Espera até ela recomeçar |
| Semana | 90% | Espera até ela recomeçar |
| Por dia, só segundo plano | 5 milhões de tokens equivalentes | Continua no dia seguinte |
| Por pesquisa | 2,5 milhões | Deixa de investigar e escreve o relatório com o que tem |
| Créditos pagos em uso | sempre | Para, e as perguntas que passam sozinhas para o Pro também |

- **O que o dono pede e espera nunca para por isto.** Os limites só valem para as conversas dos agentes que correm sozinhas (`:subagent:astro-fundo-`).
- **Esperar não perde nada:** cada passo já fica guardado ([decisão 30](0030-pesquisas-longas.md)). "Acaba já" escreve o relatório mesmo em pausa, porque é um pedido dele.
- **Diz-se porquê e até quando:** ao começar ou listar uma pesquisa, no relatório de sistemas e na página, em Estado.
- **Se não se conseguir ler o plano,** vale o máximo por dia.

Mudam-se em `astro-models`: `backgroundHours`, `backgroundWeek` e `backgroundPerDay`.

## Limitações

- **Os números são um ponto de partida.** As percentagens são uma escolha. Os máximos vêm de uma conta por alto (cerca de 115 mil por passo), porque nenhuma pesquisa longa correu ainda com este registo. Acertam-se com o que a VM medir.
- **Por confirmar na VM:** as percentagens viram-se aqui com uma conta a sério do Claude e, nos testes, com um servidor falso e o Claude Code real. Não se viram com o Pro do dono.
- **As percentagens juntam tudo o que ele faz no Claude.** Não dizem quanto é do ASTRO; isso vê-se nos tokens.
- Entre leituras, o dono pode gastar muito noutro sítio: a pausa pode chegar até 10 minutos e um passo depois.
- O dono não pode mandar avançar uma pesquisa em pausa, só acabá-la já.
