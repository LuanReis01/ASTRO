# Treino da palavra "ASTRO"

Como foi feito `packages/openclaw-web/models/astro.onnx`. Só é preciso para o treinar outra vez: nada disto corre na VM nem na página. Porquê assim e com que resultados: [decisão 11](../../docs/adr/0011-palavra-astro.md).

## Dados

| Origem | Uso | Licença |
| --- | --- | --- |
| [Common Voice 17](https://huggingface.co/datasets/fsicoli/common_voice_17_0), português, galego e espanhol | 1129 gravações de 521 pessoas com palavras acabadas em "astro" ("astro", "Castro", "cadastro"), e fala sem a palavra | CC0 |
| [Multilingual LibriSpeech](https://huggingface.co/datasets/facebook/multilingual_librispeech), português | Fala sem a palavra. As 38 gravações de "astro" servem só para medir | CC BY 4.0 |
| [FLEURS](https://huggingface.co/datasets/google/fleurs), português do Brasil | Fala sem a palavra e ruído de fundo | CC BY 4.0 |
| Vozes do [Piper](https://huggingface.co/rhasspy/piper-voices) | "Astro" sozinho em vozes inglesas e espanholas, e em frases nas vozes `cadu`, `faber` e `tugao` | A de cada voz |

As gravações não estão no repositório. O modelo não guarda nenhuma.

## Passos

Correm numa pasta à parte, com cerca de 15 GB livres, Python 3.12 e `jax optax onnx onnxruntime piper-tts scipy soundfile pyarrow`. São os programas usados uma vez, a 27 de dezembro de 2026, sem mais acabamento.

1. Descarregar os `.tsv` do Common Voice para `cv/`, os `.parquet` do MLS para `mls/`, o FLEURS para `fl/`, as vozes para `vo/` e os modelos `melspectrogram.onnx` e `embedding_model.onnx` do openWakeWord para `oww/`.
2. `pull.py` e `extract.py`: escolhem as gravações com e sem a palavra.
3. `synth.py`, `synth2.py` e `mkph.py`: criam as vozes sintéticas.
4. `align.ts`: transcreve com o Parakeet, para saber onde acaba a palavra em cada gravação (`al_*.json` e `ph_*.json`).
5. `neg.py` e `negcv.py`: características da fala sem a palavra, separadas por pessoa entre treino e teste.
6. `train2.py 8`, guardar o resultado como `feat/real12_a.npz`, `train2.py 6` e `train3.py`: exemplos com eco, ruído e volumes diferentes.
7. `fit.py 11 a.pkl` e `fit.py 12 b.pkl`: treinam dois modelos, cerca de 6 minutos cada.
8. `ens.py a.pkl b.pkl`: mede. `export.py astro.onnx a.pkl b.pkl`: junta os dois num ficheiro.
9. `pessoal.py personal.bin`: cria o ficheiro com que a página aprende a voz do dono ([decisão 19](../../docs/adr/0019-treinar-a-voz.md)).
10. `e2e.py`, `align.ts` e `answers.ts`: medem o caminho inteiro, com a transcrição.
