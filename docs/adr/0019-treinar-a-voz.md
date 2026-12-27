# 19. Treinar a voz do dono, dentro da página

**Estado:** aceite (2026-12-27)

## Contexto

Na primeira utilização real, o utilizador disse "ASTRO" três vezes e só uma foi reconhecida. Pediu que o próprio ASTRO o deixasse treinar a voz, com frases prontas.

## Decisão

- **Um ecrã na página** mostra 16 frases, uma de cada vez, e passa sozinho à seguinte: 12 vezes "ASTRO", dito de maneiras diferentes, e 4 pedidos.
- **Aprende-se no próprio aparelho**, em menos de um segundo. Não é preciso treinar na VM nem fora dela.
- **O modelo geral não muda.** Junta-se-lhe um segundo, pequeno, que compara o que ouve com a média das 12 gravações (análise discriminante linear sobre as mesmas características de fala). Vale o que tiver o resultado mais alto, por isso o treino nunca faz perder o que já se reconhecia.
- **O limiar é acertado para cada voz**, com 20 minutos de fala sem a palavra que vêm com a página: cerca de 30 enganos por hora de fala que ninguém ouve, porque a transcrição os deita fora, e cerca de um com sinal sonoro.
- **Aprende também como o Parakeet escreve o nome** quando é essa pessoa a dizê-lo, para a segunda confirmação não o recusar.
- **Guardam-se só números, na VM**, e valem em todos os aparelhos. As gravações vivem na página até ao fim do treino. A VM transcreve-as e não as guarda.
- **O resultado mostrado é honesto:** cada gravação é avaliada por um treino que não a ouviu.
- **Quem diz só "ASTRO" tem sempre resposta.** Quando o detetor fica na dúvida e a pessoa se cala, a transcrição confirma o nome e só então toca o sinal. Antes, ficava em silêncio e parecia não ter ouvido. Isto não depende do treino.

## Medições

Doze gravações para aprender e outras para testar, com eco, ruído e volumes diferentes. São vozes sintéticas que não entraram no treino do modelo geral. Seis são alemãs ou francesas a pronunciar "astro", escolhidas por serem difíceis.

| | Sem treino | Com treino |
| --- | --- | --- |
| Acorda (0,2), média de 8 vozes | 29% | 85% |
| Acorda com sinal imediato (0,6) | 19% | 62% |

Enganos do modelo da voz em 12 horas de fala contínua: 18 a 34 por hora no limiar baixo e 0,2 a 2,6 no alto.

Experimentou-se também ajustar o fim do modelo geral e treinar uma regressão com exemplos difíceis. Ambos reconheceram menos, com os mesmos enganos.

## Limitações

- **Falta validar com a voz do utilizador**, no seu microfone.
- **Não distingue pessoas.** Aprende a reconhecer melhor o dono, e não a recusar os outros.
- **Há um treino para a casa toda**, o último. Quem usar microfones muito diferentes deve treinar no que falha mais.
- **Um modelo de escuta novo** obriga a treinar outra vez. O ASTRO volta ao modelo geral até lá.
