# 40. Transcrever enquanto a pessoa fala, perceber quando acabou e ouvir só quem chamou

**Estado:** aceite (2026-12-29)

## Contexto

O utilizador acha as respostas lentas. Do fim da fala até o pedido seguir passava cerca de um segundo: 0,8 de silêncio fixo, ou 0,3 mais a transcrição da gravação inteira, que é maior quanto mais comprido for o pedido. Encurtar o silêncio sem mais nada cortava quem para para pensar.

## Decisão

- **Cada pausa de 0,16 segundos é transcrita.** Se a pessoa continuar e essa parte já tiver mais de 2,4 segundos, guarda-se, e a seguinte começa na pausa. Se for mais curta, transcreve-se outra vez junto com o que vier, porque o Parakeet erra mais em pedaços pequenos, e a VM larga a gravação anterior se ainda não a tiver começado. No fim só falta a última parte, seja o pedido curto ou comprido.
- **O silêncio que acaba o pedido depende do que se disse** (`app/voice/finished.ts`):

  | O que se transcreveu até à pausa | Silêncio |
  | --- | --- |
  | Um pedido curto ou uma pergunta, inteiros | 0,4 s |
  | Mais de 14 palavras, sem ser pergunta | 0,8 s |
  | Uma frase no ar: sem ponto final, com reticências, acabada em "para", "o", "com", ou um pedido sem o principal ("me lembra amanhã") | 1,6 s |

  Enquanto a transcrição não chega, espera-se até 1,6 s, porque sem ela o pedido também não podia seguir.
- **Quem se cala e continua ainda é ouvido.** Durante 1,5 segundos depois de o pedido seguir, e enquanto não houver resposta, "às dez" vale como continuação, sem o nome.
- **A continuação junta-se ao princípio (2026-12-30).** No primeiro teste de voz verdadeiro, 5 de 29 pedidos partiram-se numa pausa curta, e a resposta ao princípio foi deitada fora sem se ouvir. A segunda parte segue agora com o que se disse antes, e o modelo responde às duas como um pedido só, sem repetir o que uma ferramenta já fez. Não vale se a pessoa disser o nome, que começa outro pedido, nem depois de se começar a ouvir a resposta. A continuação passa sempre pelo modelo, porque as respostas imediatas só olham para a última frase. Esperar mais antes de responder também evitava os cortes, mas atrasava todos os pedidos. Com vozes sintéticas na página inteira, 10 de 10 pausas de 0,7 e de 1 segundo ficaram juntas. Com 1,4 segundos, a resposta ao princípio às vezes já se estava a ouvir.
- **O modelo sabe o que o princípio fez mesmo (2026-12-30).** No segundo teste, o dono disse "guarde esse e-mail" e, depois da pausa, "esse é o meu". O princípio foi cortado antes de guardar, e o modelo respondeu "já guardei". A VM aponta agora as ferramentas de cada pedido falado, e a continuação leva essa lista: o que ficou feito, o que falhou, o que foi interrompido, ou que ainda não se fez nada e é para fazer agora. O que acabar já depois da pausa também conta. A lista fica só em memória, para os últimos 50 pedidos.
- **Um ruído que parece o nome já não segura a resposta (2026-12-30).** Com quase certeza do nome, a voz pára logo e grava-se até 6 segundos à espera do pedido. No segundo teste, isso atrasou uma resposta pronta de 1,8 para 8 segundos. Agora, 0,3 segundos depois do nome pergunta-se à transcrição o que se ouviu. Se não houver palavra nenhuma e a conversa estiver aberta, a gravação deita-se fora e a resposta segue.
- **Um ruído que se está a transcrever já não tapa a pergunta que vem a seguir.** Antes, entre o fim de um som e a transcrição dele, a página não ouvia sem o nome.
- **Numa conversa aberta só se ouve quem a abriu.** A VM junta a cada parte 192 números que descrevem a voz (CAM++, do 3D-Speaker, licença Apache 2.0, 28 MB). A página compara-os com os de quem disse "ASTRO" e ignora outra pessoa ou a televisão. Quem disser o nome passa a ser quem se ouve. Os números vivem na página enquanto dura a conversa, e não ficam guardados. Na dúvida, com menos de 1,5 s de som ou com um pedido feito por cima da fala do ASTRO, ouve-se.
- **Sem o detetor ter ouvido o nome, só o próprio nome conta.** "Passa o sal" soa a "ASTRO" na lista de confusões do Parakeet, e entrava como um chamamento sem a primeira palavra.
- **Sem o nome, um som tem de parecer mais voz do que antes** (0,8 em vez de 0,7).
- **Se uma parte falhar, transcreve-se a gravação inteira**, como antes.
- **O WAV da página já não passa pelo ffmpeg.** Já vem como o Parakeet precisa.

## Medições

Com o VAD, o corte em partes e o Parakeet reais. A demora da transcrição é a estimada para a VM (0,2 s mais um décimo do som), por isso as esperas são estimativas.

| | Pedidos curtos ditos depressa (40, vozes sintéticas) | Frases compridas lidas (40 do FLEURS, pessoas) |
| --- | --- | --- |
| Do fim da fala até haver texto, antes (pela regra antiga) | cerca de 0,94 s | cerca de 1,5 s |
| Do fim da fala até haver texto, agora | 0,70 s | 0,99 s |
| Palavras erradas, gravação inteira | 5,1% | 4,8% |
| Palavras erradas, por partes | 5,1% | 5,5% |
| Pedidos partidos em dois | 0 | 4, em pausas de 0,8 s ou mais, que já os partiam antes |

Partes a partir de 4 segundos não deram menos erros. Em 80 pedidos inteiros, a regra do fim da frase deu 78 por acabados. Em 50 cortados a meio, enganou-se em 10, quase todos mal transcritos, ou que também podiam acabar ali ("Vai chover amanhã."). Para esses há o segundo e meio de continuação.

### Vozes e ruídos

20 pessoas do Multilingual LibriSpeech em português, a comparar uma frase de 1,5 s com outra da mesma pessoa e com as das outras. Com a semelhança mínima usada, 0,2:

| A segunda frase | Dono ignorado por engano | Outras pessoas ignoradas |
| --- | --- | --- |
| 1 s | 0,9% | 81% |
| 1,5 s | 0,1% | 77% |
| 1 s, com muito ruído nas duas | 1,6% | 81% |

Cada frase do dono dá a conhecer melhor a voz dele, e a semelhança mínima sobe para 0,25 à segunda e 0,3 à terceira. Aí, com frases de 1,8 s, o dono nunca é ignorado e as outras pessoas são em 91% das vezes. Com ruído, 1% e 89%.

São leituras gravadas com o mesmo microfone, por isso o engano com o dono deve ser maior numa sala. Quando acontece, basta dizer o nome outra vez. A comparação demora cerca de 30 ms.

De 400 ruídos do ESC-50 (cães, espirros, trovões, aspiradores), 30 parecem voz, contra 40 com o limiar antigo. Em 120 frases com pouco ruído não se perdeu nenhuma, e com muito ruído perdem-se 22 em vez de 20. O que passa é transcrito, sai vazio e é deitado fora.

## O que se rejeitou

- **Um reconhecimento que escreve à medida que ouve** (Nemotron 3.5 streaming, 320 ms): 14% de palavras erradas nos pedidos curtos, contra 5,6% do Parakeet, e mais do triplo do processador.
- **Um modelo que decide o fim da vez pelo som** (Smart Turn v3.2): deu por acabadas 85 a 96% das frases portuguesas cortadas a meio.

## Limitações

- As vozes dos pedidos curtos são sintéticas. Falta medir com o utilizador, o seu microfone e a VM.
- Cada pausa de quem fala é mais uma transcrição na VM. No FLEURS deram 3,5 por frase, com o mesmo som transcrito no total.
