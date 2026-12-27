# Modelos da escuta

Correm no navegador. A página não os vai buscar a mais lado nenhum.

| Ficheiro | O que faz | Origem | Licença |
| --- | --- | --- | --- |
| `mel.onnx` | Som em espectrograma | openWakeWord 0.4.0, `melspectrogram.onnx` | Apache 2.0 |
| `features.onnx` | Espectrograma em características de fala | openWakeWord 0.4.0, `embedding_model.onnx`, do modelo público de fala da Google | Apache 2.0 |
| `voice.onnx` | Há alguém a falar | Silero VAD, incluído no openWakeWord 0.4.0 | MIT |
| `astro.onnx` | Foi dita a palavra "ASTRO" | Treinado para este projeto, ver [treino](../../wake-word/README.md) | A do projeto |
| `personal.bin` | Como é a fala em geral, para aprender a voz do dono. São características de fala, sem som | Common Voice 17 (CC0), Multilingual LibriSpeech e FLEURS (CC BY 4.0), ver [treino](../../wake-word/README.md) | A de cada origem |
