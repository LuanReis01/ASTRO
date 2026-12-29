# 29. Previsão do tempo e páginas vigiadas

**Estado:** aceite (2026-12-28)

## Contexto

O Jarvis dos filmes não espera por perguntas: diz o que interessa quando acontece. O ASTRO só avisava do que a pessoa tivesse marcado. O dono pediu mais capacidades desse género, só com ferramentas gratuitas.

## Decisão

- **Plugin `astro-watch`, com duas ferramentas:** `astro_weather` e `astro_watch`.
- **O tempo vem da Open-Meteo.** É gratuita para uso pessoal, sem conta nem chave, até 10 000 pedidos por dia. O ASTRO faz cerca de 50. Os dados são CC BY 4.0. Só saem o nome da cidade e as coordenadas.
- **A cidade diz-se uma vez.** A previsão renova-se de meia em meia hora. Quando a mensagem fala do tempo, a previsão já vai com ela, e o ASTRO responde à primeira. Também entra no resumo da manhã.
- **Avisa até duas horas antes de chover,** e de trovoada ou rajadas acima de 75 km/h, entre as 8h e as 22h, sem repetir. Desliga-se a pedido.
- **Uma vigia consulta uma página de hora em hora,** sem gastar nenhum modelo, até o preço baixar, o produto voltar a haver ou um texto aparecer. No máximo 20 ao mesmo tempo, durante 90 dias.
- **Ao juntar uma vigia, a página lê-se logo.** Se não der para saber o preço ou o estoque, o ASTRO recusa em vez de prometer.
- **O texto da página não chega ao modelo.** Dela só saem um preço, uma moeda e sim ou não, por isso não conta como conteúdo externo.
- **Um endereço que a pessoa não escreveu pede autorização,** porque podia levar dados da memória para fora. Depois de a conversa ler conteúdo externo, pede-se sempre.
- **A VM e a rede privada ficam de fora,** também depois de um redirecionamento, com a proteção do próprio OpenClaw.
- **Perguntar só pelo tempo responde-se sem o modelo (2026-12-29):** [ADR 42](0042-respostas-prontas.md).

## Alternativas

- **Uma tarefa agendada que pesquisa todos os dias:** já existe, mas gasta quota dos modelos e corre no máximo uma vez por dia.
- **changedetection.io na VM:** faz mais, mas é mais um serviço para manter e ocupar memória.
- **Abrir as páginas num navegador na VM:** leria mais lojas, mas pesa demais para 2 CPUs.

## Limitações

- **Há lojas que recusam consultas automáticas** ou que só mostram o preço num navegador. O ASTRO di-lo quando se pede a vigia.
- **Uma promoção com menos de uma hora pode passar despercebida.**
- **O preço é o que a loja declara aos motores de busca.** Pode não contar portes nem cupões.
- **Os testes usam uma Open-Meteo e uma loja falsas,** com o OpenClaw real. O serviço verdadeiro confirma-se na VM.
