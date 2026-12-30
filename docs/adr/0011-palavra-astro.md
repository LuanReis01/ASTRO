# 11. Conversa falada, com a palavra "ASTRO"

**Estado:** aceite (2026-12-27; interrupção e conversa aberta mudadas em 2026-12-28, e o fim da conversa em 2026-12-30)

## Contexto

O utilizador quer falar com o ASTRO sem carregar em botões: diz "ASTRO", como à Alexa. Sem custos e sem comprar equipamento. A voz já corre na VM ([decisão 8](0008-voz-na-vm.md)).

## Decisão

- **A palavra é reconhecida no próprio aparelho**, dentro da página. Enquanto não a ouve, o som não sai dali nem é guardado.
- **Modelo próprio, treinado para "ASTRO"**, sobre as características de fala do openWakeWord (Apache 2.0). Os modelos já prontos do openWakeWord não têm esta palavra. Os do sherpa-onnx, em inglês e em espanhol, falharam demasiado em testes. O Porcupine exige conta e tem limites de uso.
- **Duas confirmações.** O modelo do aparelho é pequeno e engana-se. Quando acha que ouviu a palavra, grava até haver silêncio e envia à VM, onde o Parakeet transcreve. Se a frase não começar por "ASTRO", ou por algo que o Parakeet confunda com isso, é deitada fora sem ninguém dar por nada.
- **Sinal sonoro só com quase certeza** (0,6). Entre 0,2 e 0,6 grava calado, para não tocar à toa. Se a pessoa só disse o nome, a transcrição confirma-o e o sinal toca então.
- **Enquanto o ASTRO fala, só o nome o interrompe.** Antes bastava falar por cima, e na casa do utilizador os ruídos e o próprio eco cortavam-lhe as respostas. Quando parece ter ouvido o nome, transcreve logo esse segundo de som, sem esperar por silêncio, e só dá a vez à pessoa se a transcrição o confirmar. Entretanto baixa o volume ou cala-se ([decisão 45](0045-interromper.md)).
- **O nome só é preciso para começar.** Depois de cada resposta, continua a ouvir sem o nome, e a página diz "Pode falar". O silêncio não acaba a conversa: acaba-a uma despedida ("tchau", "é só isso", "obrigado"), a que responde "Até já.", ou o que está na [decisão 59](0059-conversa-que-nao-para.md). Se o detetor julgar ouvir o nome a meio da conversa e a transcrição não o tiver, a pergunta vale na mesma.
- **Sem o nome, nem tudo é um pedido.** São ignorados sons sem palavras e vozes com menos de um quarto do volume de quem chamou. O modelo sabe que o nome não foi dito, e responde só "…" ao que for claramente da televisão ou de outra conversa. Isso não é lido, e acaba a conversa.
- **A resposta é dita frase a frase**, à medida que chega. O som de cada frase toca enquanto ainda está a ser criado. Não diz nada enquanto se espera: havia "Um instante." e "Deixa eu ver.", e o dono pediu para os tirar (2026-12-28). O fim da resposta pode trazer todos os passos juntos: só se diz o que falta.
- **A transcrição faz-se nas pausas, enquanto a pessoa fala,** e o silêncio que acaba o pedido depende do que ela disse ([decisão 40](0040-ouvir-enquanto-fala.md)).
- **O som vai por HTTP,** porque o WebSocket do OpenClaw só entrega respostas inteiras. A página pede-o pela ligação autenticada e recebe um endereço ao acaso, que serve uma vez.
- **A página recarrega sozinha depois de uma atualização**, quando ninguém a está a usar nem há texto por enviar. Um teste do utilizador correu na versão antiga sem ele saber.
- **"Que horas são" e "que dia é hoje" são respondidos pelo relógio da VM**, sem o modelo.
- **O registo diz porque se ignorou um som** e quanto demorou cada transcrição e cada resposta. Nunca o que foi dito.
- **O modelo sabe que o pedido foi falado**, e que a transcrição pode ter erros.
- **Autorizações no ecrã,** porque qualquer pessoa na sala pode falar. O ASTRO avisa que precisa delas. A exceção é enviar um e-mail ([decisão 26](0026-autorizar-por-voz.md)).
- **No PC, uma janela que abre com o Windows** ([guia](../../infra/windows/ouvir-sempre.md)). No iPhone, a página aberta, ou um atalho que a abre com `?ouvir`.

## Medições

Vozes e pessoas que não entraram no treino, com o limiar usado (0,2 em dois passos seguidos):

| Teste | Reconheceu |
| --- | --- |
| A palavra sozinha, dita por brasileiros e portugueses (Common Voice e MLS; muitas são o fim de "Castro" ou "cadastro") | 71 de 79 |
| "Astro" e um pedido, vozes sintéticas `edresson` e `jeff` | 73 de 80 |
| "astro" a meio de uma frase lida depressa | 46 de 79 |

O caminho inteiro, até haver pedido para responder: 59 de 80 com essas duas vozes sintéticas, que pronunciam mal o "tr". Com `cadu`, `faber` e `tugao`, que entraram no treino com outras frases, 106 de 120. A lista de confusões do Parakeet foi feita a olhar para estas transcrições, por isso estes números são otimistas.

Enganos, em fala contínua sem a palavra: cerca de 24 ativações por hora em 12 horas, incluindo gravações com muito ruído, e 15 por hora em 4,5 horas do FLEURS. Dessas 70, **nenhuma** passou a segunda confirmação.

## Limitações

- **Falta validar com a voz do utilizador**, o seu microfone, a sua sala e a VM real. Se falhar, há um treino da voz na página ([decisão 19](0019-treinar-a-voz.md)).
- **Só ouve com a página aberta.** No PC pode estar minimizada. No iPhone tem de estar à vista e o ecrã aceso; bloqueado, não funciona, nem com os Atalhos Vocais.
- **No iPhone, ao desbloquear ou voltar de uma chamada, o microfone e o som nem sempre voltam sozinhos.** A página dá 2 segundos e abre-os outra vez. O iPhone pode voltar a pedir autorização para o microfone, ou um toque. Um separador escondido deixa de ter a vez de ouvir.
- **O PC e o telemóvel à escuta na mesma sala respondem os dois.**
- **Cada engano envia à VM alguns segundos do que se disse.** São transcritos e deitados fora, sem ficarem em lado nenhum.
- **Quem disser "ASTRO" fala com ele.** Depois disso, só ouve essa pessoa até a conversa acabar, com cerca de um engano em cada cinco vozes alheias ([decisão 40](0040-ouvir-enquanto-fala.md)).
- O eco e a interrupção foram testados com som gravado, sem altifalante real.
