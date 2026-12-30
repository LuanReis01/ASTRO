# 56. Procedimentos que já vêm com o ASTRO, e skills de terceiros

**Estado:** aceite (2026-12-30). Completa a [decisão 52](0052-skills.md), que não trazia nenhum de origem.

## Contexto

O dono pediu mais skills e plugins. Uma skill do OpenClaw é um texto que manda o modelo correr programas, e o ASTRO não lhe dá ficheiros nem comandos, de propósito. Para as usar era preciso abrir as duas coisas a um modelo que lê e-mails e páginas de desconhecidos.

Foram vistas as 53 que vêm com o OpenClaw 2026.11.35 e as mais recomendadas do ClawHub:

- **Repetem o que o ASTRO já faz:** Gmail e calendário (`gog`, `himalaya`), tempo, notícias (`blogwatcher`), documentos (`nano-pdf`, `word-docx`), voz (`openai-whisper`, `sherpa-onnx-tts`), casa (`home-assistant`), memória e navegador.
- **Pedem conta, chave ou aparelho que o dono não tem:** `notion`, `trello`, `goplaces`, `spotify-player`, `sonoscli`, `openhue`, as do macOS.
- **O ClawHub tem um passado de skills maliciosas,** com centenas retiradas em 2026, e várias das mais instaladas estavam marcadas como suspeitas em novembro (`brave-search`, `ontology`, `n8n`, `self-improving`). São números de artigos, não confirmados na origem.

## Decisão

- **Não entra código de terceiros.** O que essas skills têm de útil é o método, e o método escreve-se.
- **Seis procedimentos escritos por nós** (`packages/openclaw-memory/src/ready.ts`): rever a semana, preparar uma viagem, rever um contrato, analisar uma planilha, estudar um tema e fazer uma reclamação. Só usam ferramentas que já existem e não mudam nenhuma autorização.
- **O contrato e a planilha seguem ideias** das skills `contract-review` e `validate-data` da Anthropic ([knowledge-work-plugins](https://github.com/anthropics/knowledge-work-plugins), commit cda82fc, Apache 2.0). O texto é nosso.
- **É o código que reconhece o pedido, e não o modelo.** Assim, só pesam na mensagem que os chama. Uma lista em todas as mensagens gastava da quota gratuita.
- **O que a pessoa ensina vale mais.** Um procedimento dela com o mesmo nome fica no lugar do de origem.
- **Um trabalho longo segue um destes** quando o modelo diz o nome dele.
- **Veem-se na página,** em Memória, e não se apagam. Não vão na exportação nem na cópia, porque não são dados da pessoa.

## Limitações

- Um pedido dito de forma muito diferente não é reconhecido, e o ASTRO responde como antes.
- Os passos vão só na mensagem que os chama. Se o ASTRO fizer uma pergunta pelo meio, tem de os reler com `astro_procedure_read`.
- Não foram experimentados com um modelo verdadeiro, só com o simulado.
