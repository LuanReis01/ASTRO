# 8. Voz na própria VM, com Parakeet e Piper

**Estado:** aceite (2026-12-27). A voz por omissão muda quando o utilizador escolher outra.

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

**Fala**, com seis frases típicas do ASTRO:

| Modelo | Tempo | Primeira frase | Observações |
| --- | --- | --- | --- |
| **Piper** (cadu, faber, jeff, dii, miro) | 0,09 a 0,11 | 0,4 a 0,6 s | Lê bem números |
| Supertonic 3 | 0,42 | 2,8 s | Troca valores: "R$ 1.250,00" sai como outro número |
| Kokoro | 0,72 | 3,8 s | Demasiado lento para conversar |

Um classificador de sotaque deu todas estas vozes como brasileiras e a voz de controlo, do Piper português, como europeia. A naturalidade não se mede assim: é o utilizador que a ouve e escolhe.

## Decisão

- **Reconhecer com o Parakeet Ultra em vez do Whisper.** É mais certeiro e cerca de 18 vezes mais rápido do que o Whisper small.
- **Falar com o Piper.** Por omissão, a voz `cadu`, a que o reconhecimento percebeu melhor.
- **Correr ambos com o `sherpa-onnx`**, do npm, que tem versão ARM64. Fica na linha 1.x: a 2.x deixou de incluir as regras de pronúncia de que o Piper precisa.
- **Um serviço à parte, sempre carregado,** com utilizador próprio, sem rede e só acessível ao Gateway por um socket local. Uma falha na voz não derruba o ASTRO.
- **Ligar ao OpenClaw só por configuração**, com o plugin `tts-local-cli` e um modelo de transcrição do tipo `cli`. Não há plugin próprio.

## O que os testes com um Gateway real mostraram

- `echoTranscript` tem de ficar desligado. Com ele, a transcrição aparece na conversa das aplicações, mas o modelo deixa de a receber.
- Com `tts.auto` ligado, o áudio é criado mas não chega à conversa: o OpenClaw só o anexa se o modelo puder ler ficheiros, o que a política recusa. As aplicações pedem a fala com `tts.speak` ou `talk.speak`.

## Limitações

- Na conversa por voz das aplicações do OpenClaw, é o telemóvel que reconhece a fala. A Apple pode usar os servidores dela. A nossa transcrição serve as mensagens de voz.
- A transcrição só começa no fim da gravação, e a fala só chega depois de toda sintetizada.
- Falta validar na VM e com a voz do utilizador, num telemóvel real.
