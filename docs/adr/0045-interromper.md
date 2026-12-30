# 45. Calar-se logo com o nome, e não com um ruído

**Estado:** aceite (2026-12-30)

## Contexto

Enquanto o ASTRO fala, só o nome o interrompe ([decisão 11](0011-palavra-astro.md)). Quem dizia "ASTRO, para" ainda o ouvia mais de um segundo, porque ele só se calava depois da transcrição. E baixava a voz com portas, cães e tosses, que o detetor da palavra confunde com o nome.

Faltava também um caso: quando o microfone apanhava o próprio ASTRO a dizer "Eu sou o ASTRO, o seu assistente", ele calava-se e respondia a si mesmo.

## Decisão

- **Com quase certeza (0,95), cala-se antes de a transcrição confirmar.** Se afinal não era o nome, continua na palavra em que ia. Entre 0,6 e 0,95 só baixa o volume, como antes.
- **O nome é uma voz.** O detetor de voz tem de ter ouvido fala em pelo menos 3 dos últimos 7 passos de 80 ms. Um estrondo sozinho não baixa a voz nem vai à transcrição.
- **Pergunta também quando mal ouviu o nome** (2026-12-30). A voz do ASTRO tapa parte da palavra, e chamadas certas ficavam abaixo do limiar de 0,2. Enquanto ele fala, a partir de 0,03 já se transcreve, mas ele não baixa a voz nem se cala antes da resposta, e só o próprio nome serve: "acho" ou "a sua" não. O que se aprendeu da voz do dono continua a contar só a partir de 0,2, para onde foi acertado.
- **Pergunta à transcrição 0,16 segundos depois do nome, e outra vez aos 0,4.** Antes esperava sempre 0,4. A segunda pergunta serve para quando o nome ainda vinha cortado: só com a primeira perdiam-se 9 das 166 chamadas.
- **O mesmo som não o engana duas vezes.** Depois de a transcrição dizer que não era o nome, só volta a contar quando a pontuação baixar.
- **O que o ASTRO está a dizer não é um chamamento.** Se a frase que diz, ou a anterior, tem o nome dele, não se cala só pelo detetor. E uma transcrição em que mais de 60% das palavras são dessa frase é o eco, e deita-se fora.
- **"Espera", "um momento" e "para de falar" também o calam,** sem irem ao modelo.
- **A voz começa a criar-se quando o texto chega à VM,** e não quando a página vem buscar o som. Poupa uma ida e volta pela rede em cada resposta. Se a página não vier em 2 segundos, a VM para de a criar, para não atrasar a frase seguinte.

## Medições

Detetor, voz do ASTRO e Parakeet reais, com a voz dele a chegar ao microfone baixinha (3%), como depois do cancelamento de eco. A demora da transcrição é a estimada para a VM. Sete frases com o nome, por cinco vozes sintéticas, a duas velocidades e três volumes.

| | Antes | Agora |
| --- | --- | --- |
| Do princípio de "ASTRO" até se calar, mediana | 1,36 s | 0,56 s |
| Chamadas que o interrompem | 166 de 210 | 169 de 210 |
| Com 250 ruídos do ESC-50: baixou a voz | 37 | 18 |
| Com os mesmos ruídos: calou-se um instante | 0 | 4 |
| Com 150 frases de outras pessoas: baixou a voz | 7 | 2 |
| Ruídos ou frases que interromperam a resposta | 0 | 0 |

Na página inteira, com o Gateway, o microfone a fingir e o mesmo eco:

| | Antes | Agora |
| --- | --- | --- |
| Do princípio de "ASTRO" até se calar, mediana | 1,44 s | 0,77 s |
| Chamadas que o interromperam | 12 de 12 | 11 de 12 (falhou uma dita baixinho) |
| 25 ruídos: baixou a voz | 2 | 0 |

Com o ASTRO e a página na mesma máquina, criar a voz mais cedo quase não se nota (283 para 277 ms da primeira frase ao primeiro som). O ganho é o tempo de uma ida e volta entre o aparelho e a VM, que não foi medido.

### Onde fica o tempo de uma resposta que precisa do modelo

Três conversas faladas, na versão de antes e nesta, uma a seguir à outra na mesma máquina: 2,5 segundos do fim da fala ao primeiro som nas duas, com um modelo a fingir que demora 0,9. O resto é a transcrição (até 0,65), a preparação do OpenClaw (0,4 a 1,2 conforme a carga da máquina) e o arranque da voz (0,3 a 0,4). A preparação reparte-se por centenas de passos do OpenClaw, sem nenhum que valha a pena cortar.

### Com as chamadas mal ouvidas (2026-12-30)

As mesmas vozes, mais 236 frases de outras pessoas:

| | Antes | Agora |
| --- | --- | --- |
| Chamadas que o interrompem, sem eco | 193 de 210 | 207 de 210 |
| Com o eco que sobra do cancelamento (3%) | 169 de 210 | 184 de 210 |
| Com muito eco (15%) | 108 de 210 | 126 de 210 |
| 250 ruídos: baixou a voz, calou-se um instante | 18 e 4 | 18 e 4 |
| 386 frases de outras pessoas: baixou a voz | 3 | 3 |
| Ruídos ou frases que interromperam a resposta | 0 | 0 |
| Transcrições em 44 minutos de ruído seguido | 126 | 334 |

Na página inteira, com o eco de 3%, 20 chamadas em três volumes: ouviu as 20, e calou-se em 0,69 s (mediana). 25 ruídos: nenhum lhe baixou a voz.

O preço são mais transcrições na VM enquanto ele fala com barulho à volta, cerca de oito por minuto.

## O que se rejeitou

- **Baixar mais o limiar, para 0,02.** Mais do dobro das transcrições, por mais 9 chamadas.
- **Subir o volume da gravação antes de a transcrever.** Mais 2 chamadas em 210 num caso, menos 2 noutro.

- **Calar-se logo a partir de 0,6 ou 0,8.** Mais 23 a 37 chamadas paravam no instante, mas os ruídos que o calavam passavam de 4 para 10 a 19 em 250.
- **Tirar a saudação que se dá ao Parakeet antes de cada pedido.** Poupava 40 a 80 ms nos pedidos curtos, mas foi ela que acabou com os nomes e pedidos mal transcritos ([decisão 8](0008-voz-na-vm.md)).
- **Dizer a primeira resposta por bocados, na vírgula.** Podia começar mais cedo em frases compridas, mas uma voz que acaba a meio da frase soa pior, e a queixa era a voz robótica. Não se mediu.

## Limitações

- Cerca de uma em cada oito chamadas por cima da fala não é reconhecida, sobretudo as ditas muito baixinho e o nome a meio da frase ("Ei ASTRO, silêncio"). Sem eco, por exemplo com auscultadores, são 3 em 210. Com muito eco no microfone, 4 em cada 10.
- Quem disser só "ASTRO" enquanto ele próprio diz o seu nome tem de dizer mais uma palavra.
- As vozes são sintéticas. Falta o altifalante e a sala do utilizador.
