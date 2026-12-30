# 39. Fazer documentos Word, Excel e PDF

**Estado:** aceite (2026-12-29)

## Contexto

O dono quer pedir, por voz ou por texto, "faz uma folha com as despesas do mês" ou "escreve uma carta para o senhorio" e receber um ficheiro a sério, no PC e no iPhone, que possa mandar alterar. O ASTRO lia documentos mas não fazia nenhum.

## Decisão

- **Uma ferramenta, `astro_document_write`, no plugin que já guarda os documentos.** O modelo escreve Markdown e o ASTRO faz o ficheiro. O mesmo texto serve os três formatos, por isso "passa isso para PDF" não custa nada a escrever.
- **As contas são do ASTRO, e não do modelo.** Uma célula com `=B*C` ou `=SUM()` é calculada ao fazer o ficheiro, em qualquer formato. No Excel fica também a fórmula. O iPhone e a página não calculam, e um PDF muito menos. Há 14 funções. Uma conta que não se saiba fazer volta ao modelo com a célula e o motivo, em vez de chegar errada à pessoa.
- **Uma coluna sem número é a da própria linha, e `SUM()` soma o que está por cima.** Assim, juntar uma linha ao meio não estraga as outras.
- **Mudar é trocar pedaços.** `changes` leva só o que muda. Reescrever o documento gastava o plano e arriscava mexer no resto.
- **Cada mudança é um ficheiro novo**, com o número da versão. O anterior continua na conversa, e "desfaz isso" volta a ele.
- **Os números leem-se como cá se escrevem** (1.234,50 €, 15%, 31/12/2026) e ficam no Excel como números e datas. Códigos postais, telefones e IBAN ficam como texto. Um texto nunca passa a fórmula.
- **Nada vem de fora.** Imagens e endereços estranhos num texto não se vão buscar, e a biblioteca dos PDFs não tem acesso à Internet nem ao resto do disco.
- **Nível 1, sem perguntar.** É um ficheiro novo que só o dono vê. O que a ferramenta devolve é o nome e os números das contas.
- **Tudo corre na VM, numa thread à parte com tempo limite**, com bibliotecas livres em JavaScript (docx, pdfmake). O ficheiro do Excel escreve-se aqui: a biblioteca mais usada para isso não tem uma versão nova desde 2023.
- **Na página**, um cartão por baixo da resposta deixa ver o documento ali mesmo. No PC baixa-se. No iPhone abre a janela de partilha, para guardar nos Ficheiros, abrir no Excel ou imprimir: um download na aplicação do ecrã principal abria uma vista sem saída. Com a conversa fechada, o cartão aparece junto do eclipse.
- **Encontra-se pelo nome, em qualquer conversa.** O modelo só é lembrado dos que fez nas últimas 12 horas, para a ferramenta não ir em todas as mensagens durante um ano.

## Quanto gasta

- A ferramenta e as instruções acrescentam cerca de 2 400 letras (uns 700 tokens) a cada pedido ao Claude. No modelo gratuito só vão quando a conversa fala de documentos.
- Fazer um documento é escrevê-lo uma vez: uma carta curta são umas 1 200 letras, e uma folha com 20 linhas umas 1 000. Mudar um valor são menos de 100.
- Cada documento deixa uma linha em `sudo astro registos` com as letras escritas, o tamanho e o tempo, sem o nome nem o texto. Que parte do plano Pro isso representa só se vê na conta real.

## Limitações

- **Os ficheiros ficam um ano na VM.** Vão nas cópias de segurança.
- **Só muda documentos que ele fez.** Um Word ou Excel enviado pela pessoa continua a ser recusado.
- **Não põe imagens, gráficos nem logótipos**, e o máximo são 30 000 letras.
- **Não guarda no PC.** Baixa-se pela página ou [segue por e-mail](0021-google.md).
- **A letra dos PDFs não tem emojis**, que são retirados.
- **Testado com o OpenClaw e o Chrome verdadeiros e modelos falsos.** Os ficheiros foram abertos com o LibreOffice. Falta ver no Word e no Excel, num iPhone e com o Claude a escrever.
