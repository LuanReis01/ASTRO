# 48. Onde a pessoa está

**Estado:** aceite (2026-12-30)

## Contexto

O utilizador perguntou o tempo de viagem "daqui" e o ASTRO teve de perguntar de onde. Autorizou o ASTRO a ver a localização do iPhone, e disse que no computador está sempre em casa.

## Decisão

- **A página lê a localização só quando o pedido depende dela:** "aqui perto", "daqui para", "onde estou" e, no telemóvel, também o tempo, os trajetos e os sítios do dia a dia. "Daqui a 20 minutos" não conta. Decide-o a página (`where.ts`), antes de enviar o pedido.
- **O iPhone pede a autorização dele.** Se for recusada ou não houver sinal, o pedido segue na mesma, e o ASTRO diz o que falta e como se liga.
- **O computador nunca pergunta:** diz que está em casa, e vale a cidade guardada.
- **Não fica registo.** As coordenadas ficam em memória, ligadas a um só pedido, dez minutos no máximo. Não vão para a base de dados, para o registo nem para a conversa.
- **As coordenadas não saem da VM.** O nome da terra vem de uma lista do GeoNames que vai no pacote (51 mil terras, 768 KB). O modelo recebe só o nome, e é com ele que pesquisa ou vê o tempo. O nome fica no que o modelo gratuito recebe e no que se pesquisa.
- **A menos de 10 km de casa é estar em casa.** Mais longe, a previsão já pronta não se usa, porque é a de casa.

## Limites

- O ASTRO sabe a terra, e não a rua. "A farmácia mais perto" é a da localidade, sem distâncias a pé, e um tempo de viagem vem da pesquisa, sem o trânsito do momento.
- O iPhone só dá a localização com a página aberta.
