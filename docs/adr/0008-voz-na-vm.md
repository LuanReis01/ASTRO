# 8. Voz na própria VM, com Parakeet e Pocket TTS

**Estado:** aceite (2026-12-27). Revista no mesmo dia: a voz `astro` substituiu as do Piper, de que o utilizador não gostou. Corrigida a 2027-01-01: a voz em uso não é a original, mas uma do próprio Aureon. Ver a [decisão 66](0066-manter-a-voz.md).

## Contexto

O ASTRO tem de ouvir e falar português do Brasil sem serviços pagos e dentro da VM: 2 processadores ARM64 e 12 GB de RAM, dos quais o Gateway usa cerca de 2,1 GB. O plano previa avaliar o Whisper e o Piper.

O OpenClaw já trata do resto: recebe mensagens de voz, tem o modo de conversa por voz nas aplicações e aceita programas locais para transcrever e para falar. Não corre, porém, nenhum modelo residente: cada pedido teria de os carregar de novo, cerca de 2 segundos para o reconhecimento.

## Medições

Máquina ARM64 do GitHub com 2 processadores Neoverse N2. Os da Oracle (Neoverse N1) são de uma geração anterior e serão mais lentos; a diferença entre modelos também pode mudar. Falta repetir a medição na VM. "Tempo" é o tempo de cálculo por segundo de áudio: acima de 1, não acompanha a fala.

**Reconhecimento**, com 40 frases (7,6 minutos) de brasileiros do conjunto FLEURS:

| Modelo | Palavras erradas | Tempo | RAM |
| --- | --- | --- | --- |
| **Parakeet Ultra 0.6B, int8** | **3,5%** | **0,06** | 1,5 GB |
| Parakeet v3 0.6B, int8 | 5,0% | 0,05 | 1,5 GB |
| Whisper base, q5 | 13,5% | 0,30 | 0,2 GB |
| Whisper small, q5 | 7,9% | 1,06 | 0,5 GB |

O Whisper large-v3-turbo fica fora da tabela: a medição foi iniciada, mas não havia resultado quando esta decisão foi escrita. A escolha não depende dele.

Num ficheiro em silêncio, o Whisper small escreveu "[MÚSICA DE FUNDO]". O Parakeet não escreveu nada. Num assistente, texto inventado torna-se um pedido.

**Fala rápida**, com pedidos curtos ("Astro, que horas são?") de 5 vozes sintéticas, e 24 frases do FLEURS lidas por pessoas. Palavras erradas:

| Modelo | Pedidos, ritmo normal | Pedidos, 1,7 vezes mais depressa | FLEURS, normal | FLEURS, 2 vezes mais depressa |
| --- | --- | --- | --- | --- |
| Parakeet Ultra | 18% | 35% | 2% | 6% |
| **Parakeet Ultra com saudação** | **12%** | **23%** | **2%** | **7%** |
| Parakeet v3 | 20% | 42% | 4% | 7% |
| Cohere Transcribe 2 Nano, em português | 13% | 38% | 3% | 8% |

Com a saudação, ficaram certos 17 dos 40 pedidos rápidos, em vez de 1. O nome dito sozinho saiu certo em 8 de 15 gravações, em vez de 3. Em 36 gravações sem o nome, uma foi aceite por engano. Abrandar o som não ajudou.

**Fala**, com seis frases típicas do ASTRO. O Pocket TTS foi medido depois, com outra frase de 13 segundos, e o tempo inclui o arranque do programa (663 MB de RAM enquanto fala):

| Modelo | Tempo | Primeira frase | Observações |
| --- | --- | --- | --- |
| **Piper** (cadu, faber, jeff, dii, miro) | 0,09 a 0,11 | 0,4 a 0,6 s | Lê bem números |
| **Pocket TTS**, 6 camadas (voz `astro`) | 0,31 | não medida; 0,5 s para dizer "Pronto." | Lê mal algarismos e siglas |
| Supertonic 3 | 0,42 | 2,8 s | Troca valores: "R$ 1.250,00" sai como outro número |
| Kokoro | 0,72 | 3,8 s | Demasiado lento para conversar |

Um classificador de sotaque deu todas estas vozes como brasileiras e a voz de controlo, do Piper português, como europeia. A naturalidade não se mede assim: é o utilizador que a ouve e escolhe.

## Decisão

- **Reconhecer com o Parakeet Ultra em vez do Whisper.** É mais certeiro e cerca de 18 vezes mais rápido do que o Whisper small.
- **Dar ao Parakeet uma saudação antes de cada pedido feito na página.** Ouve primeiro "Oi, Astro.", na voz do ASTRO, e essa parte do texto é deitada fora. Fica a saber a língua e o nome que aí vêm. Sem isto, na primeira utilização real "que horas são", dito depressa, saiu "coração", e o nome saiu em letras russas.
- **Falar com uma voz original, a `astro`, no Pocket TTS da Kyutai.** O utilizador ouviu as quatro vozes do Piper e pediu uma mais limpa e educada, ao estilo do Jarvis. Escolheu-a entre três, criadas a partir de descrições com o Qwen3-TTS VoiceDesign, que é demasiado lento para a VM. Não imita nenhuma pessoa.
- **Dizer essa voz com um modelo treinado só com português do Brasil** (2026-12-28), o [Aureon-TTS-PTBR](https://huggingface.co/plvictor/Aureon-TTS-PTBR), porque o utilizador achava a voz robótica. É um Pocket TTS, com o mesmo programa e a mesma velocidade. A licença, CC BY-NC 4.0, só deixa usá-lo sem fins comerciais. Tem um defeito: repete muitas vezes as frases curtas ("Pronto. Pronto."), até às 21 letras. Por isso, nas que têm menos de 30, o som acaba na primeira pausa depois do tempo que a frase leva a dizer. Em 60 falas de 10 frases, nenhuma saiu repetida ou cortada. Antes, essas frases eram ditas pelo modelo da Kyutai, e o utilizador ouvia duas vozes. O modelo da Kyutai de 24 camadas soa melhor segundo o autor, mas não acompanha a fala com 2 processadores.
- **Manter as vozes do Piper** como alternativa mais leve.
- **O Pocket TTS fica carregado e entrega o som à medida que o cria.** Antes arrancava a cada fala e só entregava a frase completa: na VM, 3,3 segundos numa frase de 131 letras. Assim, na máquina de desenvolvimento, o primeiro som sai em 0,2 segundos em vez dos 2,3 da frase toda. Ocupa cerca de 700 MB em permanência. Se falhar, arranca outra vez na fala seguinte. Escuta numa rede fechada, que só o serviço de voz vê.
- **Se a pessoa fala por cima, a fala em curso é cancelada,** e a transcrição não espera por ela: ouvir e falar têm filas separadas.
- **Escrever tudo por extenso antes de falar.** Com algarismos, o Pocket TTS disse outra coisa ("1250 reais" saiu "dois sobre reais"). O nosso código trata de números, valores, datas, horas, unidades e siglas.
- **Não aumentar a expressividade do modelo.** A temperatura 0,6 e 0,8 não deu mais variação de tom do que a original, 0,3, e trouxe palavras repetidas. A naturalidade vem do texto: pausas, siglas e um modo de falar próprio para voz em `agents/astro/SOUL.md`.
- **Correr o Parakeet e o Piper com o `sherpa-onnx`**, do npm, que tem versão ARM64. Fica na linha 1.x: a 2.x deixou de incluir as regras de pronúncia de que o Piper precisa.
- **Um serviço à parte, sempre carregado,** com utilizador próprio, sem rede e só acessível ao Gateway por um socket local. Uma falha na voz não derruba o ASTRO.
- **Ligar ao OpenClaw só por configuração**, com o plugin `tts-local-cli` e um modelo de transcrição do tipo `cli`. Não há plugin próprio.

## O que os testes com um Gateway real mostraram

- `echoTranscript` tem de ficar desligado. Com ele, a transcrição aparece na conversa das aplicações, mas o modelo deixa de a receber.
- Com `tts.auto` ligado, o áudio é criado mas não chega à conversa: o OpenClaw só o anexa se o modelo puder ler ficheiros, o que a política recusa. As aplicações pedem a fala com `tts.speak` ou `talk.speak`.

## Limitações

- Na conversa por voz das aplicações do OpenClaw, é o telemóvel que reconhece a fala. A Apple pode usar os servidores dela. A nossa transcrição serve as mensagens de voz.
- Nas aplicações do OpenClaw, a fala só chega depois de toda sintetizada. Na página, chega aos poucos ([decisão 11](0011-palavra-astro.md)).
- Os géneros e as siglas seguem regras simples: uma palavra invulgar pode sair no género errado ou soletrada sem precisar.
- Falta validar na VM e com a voz do utilizador, num telemóvel real.
