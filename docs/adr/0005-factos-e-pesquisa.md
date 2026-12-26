# 5. Factos com versões e pesquisa híbrida local

**Estado:** proposto (2026-12-26)

## Contexto

O ADR 2 escolheu PostgreSQL com pgvector. Faltava decidir como se corrige, se esquece e se pesquisa em português, sem serviços pagos e dentro de cerca de 0,8 GB de memória.

## Decisão

- **Versões:** uma correção cria um facto novo e retira o anterior da pesquisa. Todas as versões partilham uma linhagem, e esquecer apaga a linhagem inteira.
- **Confiança na origem:** `user` > `assistant` > `external`. Só uma origem igual ou superior corrige um facto.
- **Escritas uma de cada vez:** com um só utilizador não há custo, e evita que uma correção escape a um pedido de esquecimento simultâneo.
- **Texto:** o PostgreSQL reduz as palavras em português. A função `memory.fold` acrescenta plurais que ele não reduz, como reuniões/reunião, e ignora acentos.
- **Significado:** modelo `multilingual-e5-base` em 8 bits (licença MIT), a correr no servidor com ONNX Runtime. Versão e checksums fixos.
- **Sem índice aproximado:** compara todos os vetores, o que é exato.

## Medições

Feitas num contentor x86_64 com 4 CPU. A VM é ARM64 com 2 OCPU, por isso têm de ser repetidas lá.

| Medida | Resultado |
| --- | --- |
| Só texto, 30 perguntas do critério, 61 factos | 11 nos 5 primeiros |
| Texto e significado | 27 nos 5 primeiros (o mínimo é 27) |
| Memória do processo com o modelo | 630 MB |
| Pesquisa com 10 000 factos | 58 ms |

O modelo e os pesos foram escolhidos com outras 30 perguntas (`TUNING`), nas quais o resultado foi 28. A versão `small` do modelo gasta 410 MB, mas com os primeiros pesos ficou em 24 no critério. O EmbeddingGemma também acertou 28 em `TUNING`, só por significado, mas gastou 1,5 GB e demorou 215 ms por pergunta.

## Limitações

- **O resultado está no mínimo aceite.** Uma pergunta como "Que automóvel tenho?" ainda falha quando o facto só diz "Conduz um Renault Clio". O agente pode compensar, guardando factos com palavras mais explícitas.
- **A pesquisa devolve sempre os factos mais próximos**, mesmo que nenhum responda à pergunta.
- **Factos contraditórios com textos diferentes não são detetados.** Quem chama tem de usar `correct`.
- **Esquecer não altera cópias de segurança já feitas.**
