# Voz

Transforma áudio em texto e texto em áudio, em português do Brasil, dentro da própria máquina. Nada do que se diz sai dela. As escolhas e as medições estão na [decisão 8](../../docs/adr/0008-voz-na-vm.md).

É um serviço à parte do Gateway, com os modelos sempre carregados. O OpenClaw chama-o para:

| Pedido de uma aplicação | O que acontece |
| --- | --- |
| Mensagem com um áudio anexado (`chat.send`) | O modelo recebe a transcrição |
| `tts.speak` com `text` | Devolve o áudio em `audioBase64`, em MP3 |
| `talk.speak`, na conversa por voz das aplicações | O mesmo |

Antes de falar, o texto é preparado: `R$ 1.250,00` passa a "1250 reais", `14h30` a "14 e 30", e saem o Markdown, os endereços e os emojis.

## Vozes

`cadu` (por omissão), `faber` e `jeff` têm dados de treino em domínio público (CC0). A `dii` só pode ter uso não comercial (CC BY-NC-SA 4.0). O reconhecimento usa o Parakeet Ultra (CC BY 4.0).

## Experimentar

Precisa do `ffmpeg`.

```bash
export ASTRO_VOICE_MODEL_DIR=/caminho/para/os/modelos
export ASTRO_VOICE_SOCKET=/tmp/astro-voz.sock
export ASTRO_VOICE=cadu                 # opcional
pnpm voice download                     # cerca de 740 MB, uma só vez
pnpm voice serve                        # deixar a correr
echo "Bom dia." | pnpm voice speak ola.mp3
pnpm voice transcribe ola.mp3
pnpm test:integration:voice             # com um Gateway real
```

## Limites

- Até 15 minutos por áudio e 5000 caracteres por fala.
- Um pedido de cada vez. Os outros esperam.
- Transcreve no fim da gravação, não enquanto se fala.
