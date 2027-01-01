# 66. Uma voz original mais grave e com mais entoação, dita pelo Pokka Mini

**Estado:** proposta (2027-01-01). Espera que o dono ouça as amostras e escolha a voz. Substitui a parte da fala da [decisão 8](0008-voz-na-vm.md); o reconhecimento fica igual.

## Contexto

O dono pediu uma voz original, masculina, grave, calma e com entoação humana, ao estilo do J.A.R.V.I.S., sem clonar ninguém e sem custos. Pediu também que os programas fossem comparados antes de escolher.

**A comparação mostrou um erro na decisão 8.** Desde 28 de dezembro, a voz `astro` não era a voz original que o dono escolheu. O Aureon-TTS-PTBR só traz quatro vozes e, com as quatro referências novas comparadas, fala sempre com a "Rogério", feita a partir de gravações em domínio público de um leitor voluntário do LibriVox. Num comparador de vozes, em que 1 é a mesma voz:

| Som | Parecença com a voz escolhida | Parecença com o Aureon a falar como "Rogério" |
| --- | --- | --- |
| Aureon com a voz escolhida | 0,78 | 1,00 |
| Aureon com outra voz nova | 0,78 | 1,00 |
| XTTS com a voz escolhida | 0,94 | |
| Pokka com a voz escolhida | 0,95 | |

## Medições

Seis frases do ASTRO (agenda, humor, má notícia, pergunta, confirmação, valores). "Tempo" é o tempo de cálculo por segundo de som, com dois processadores x86 a 2,3 GHz; acima de 1, não acompanha a fala. "Variação" é a do tom, em semitons: quanto maior, menos monótona. Nenhum número diz se uma voz é agradável: isso é o dono que ouve.

| Programa | Licença | Tempo | Respeita uma voz nova | Tom e variação |
| --- | --- | --- | --- | --- |
| Piper (faber) | dados CC0 | 0,10 | não | 165 Hz, 3,29 |
| **Pokka Mini** | Apache 2.0 | **0,2 a 0,4** | sim | conforme a voz, ver abaixo |
| Pokka | Apache 2.0 | 0,8 a 1,5 | sim | 91 Hz, 3,28 (voz C) |
| Aureon | CC BY-NC 4.0 | 0,6 | não | 123 Hz, 3,84 |
| Pocket TTS da Kyutai | CC BY 4.0 | 0,5 | sim | 78 Hz, 2,46 (voz C) |
| Kokoro | Apache 2.0 | 0,6 | não | 131 Hz, 3,26 |
| XTTS-v2 | própria, não comercial | 3,5 | sim | 111 Hz, 4,12 |
| VoxCPM2, com 4 processadores | Apache 2.0 | 4,4 | sim, e cria vozes | conforme a voz |
| Chatterbox, uma só frase | MIT | 11,6 | sim | 119 Hz, 2,56 |

O Aureon, a Kyutai, o Kokoro, o XTTS e o Chatterbox foram medidos em Python. Na VM, o Aureon corre num programa mais rápido. O XTTS e o Chatterbox foram medidos ao mesmo tempo, o que os atrasa, mas não o bastante para mudar a conclusão. O NeuTTS Mini 1 ficou por medir, porque só se descarrega depois de o dono aceitar os termos.

Numa máquina ARM64 do GitHub com dois processadores, dentro do serviço do ASTRO, o Pokka Mini deu o primeiro som em 405 ms e precisou de 0,24 s por segundo de som. Os processadores da Oracle são mais antigos e devem ser mais lentos.

O classificador de sotaque deu todos como brasileiros.

**Vozes novas**, criadas com o VoxCPM2 e ditas pelo Pokka Mini:

| Voz | Tom | Variação | Palavras erradas em 109 |
| --- | --- | --- | --- |
| instalada (Aureon) | 123 Hz | 3,84 | 0 |
| A | 111 Hz | 3,85 | 0 |
| B | 100 Hz | 4,67 | 0 |
| C | 86 Hz | 3,26 | 0 |

Em 18 frases difíceis (datas, valores, nomes, siglas), as três acertaram em tudo, menos palavras de uma sílaba que o reconhecimento confunde ("Sim"). Em 20 frases curtas da voz B nenhuma saiu repetida, um defeito do Aureon que obrigava a cortar o som.

## Decisão

- **Falar com o Pokka Mini.** É o único medido que acompanha a fala com folga, respeita uma voz nova e guarda a entoação dela. O primeiro som sai em 0,2 a 0,4 segundos. Ocupa cerca de 200 MB, e a licença é livre.
- **Criar a voz fora da VM com o VoxCPM2,** a partir de uma descrição curta em inglês. As descrições longas ou em português saíram agudas. A VM só recebe o timbre, em `vozes/astro.npy`.
- **Correr só a parte nativa do Pokka** com o Python que a VM já tem, sem instalar dependências. Os dois programas vêm do PyPI, com versão e soma fixas.
- **Comparar sempre a voz dita com a referência** antes de a dar por pronta. O sotaque e a clareza não mostram que a voz é outra.

## Consequências

- Saem o Aureon, o Pocket TTS e o corte das frases repetidas. O ASTRO deixa de ter uma voz com licença não comercial por omissão.
- O texto continua a ser escrito por extenso antes de falar.
- Não há controlo direto da emoção: vem da voz de referência, da pontuação e das palavras.
- O programa é para o Python 3.12. Uma VM com outro Ubuntu precisa de outro NumPy.
