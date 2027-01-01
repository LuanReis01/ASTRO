# 63. Câmbio e temporizadores à vista

**Estado:** aceite (2026-12-31)

## Contexto

"Quanto está o dólar?" fazia uma pesquisa na internet e o modelo lia o valor numa página, às vezes antiga. As conversões eram contas do modelo gratuito, que se engana. "Me avisa em 10 minutos" já criava um lembrete, mas não se via quanto faltava.

## Decisão

- **O câmbio vem da Frankfurter,** gratuita, sem conta nem chave. São taxas de referência, quase sempre uma por dia. Só saem os códigos das moedas.
- **As perguntas simples respondem-se sem o modelo,** com a conta feita pelo código. As outras têm a ferramenta `astro_currency`. Se o pedido não vier da página ou a consulta falhar, segue para o modelo com o valor já lido ou com a indicação de usar a ferramenta. Só se ela falhar é que pesquisa na internet, e diz de quando é o valor.
- **A resposta diz de que dia é o câmbio.** Uma taxa com mais de 10 dias, de outras moedas ou sem valor é recusada. A fonte data às vezes a taxa do dia seguinte: aí diz-se "câmbio de referência mais recente", porque um dia que ainda não chegou não se diz (2027-01-01).
- **Sem outra moeda no pedido, usa-se a do país da pessoa,** pelo fuso horário do ASTRO.
- **Um temporizador é um lembrete.** A página mostra a contar os que acontecem uma vez e faltam menos de 60 minutos, no máximo três. Cancelar pede um segundo toque.

## Alternativas

- **Outros serviços de câmbio:** os que dão valores ao minuto pedem conta e chave.
- **Continuar só com a pesquisa:** mais lenta, e o valor depende da página encontrada.
- **Uma ferramenta só para temporizadores:** repetia os lembretes, que já sobrevivem a um reinício e avisam no telemóvel.

## Limitações

- Não é o valor ao minuto nem o que um banco cobra.
- O aviso de um temporizador pode sair até 10 segundos depois da hora.
- Um temporizador pedido noutro aparelho aparece em até 15 segundos.
