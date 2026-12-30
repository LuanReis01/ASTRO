# 23. Ler PDFs, fotos, Word e Excel enviados na página

**Estado:** aceite (2026-12-28), com Word e Excel desde 2026-12-30

## Contexto

O dono quer enviar um PDF ou uma foto na página e pedir ao ASTRO que os analise. O OpenClaw já aceita anexos, mas uma experiência com o Gateway real mostrou três problemas: o texto do anexo entra na mensagem como se fosse o dono a falar, o que abria portas que dependem das palavras dele (ver o ecrã, a memória, a escolha do modelo); os PDFs chegavam por ler; e o Claude Code recebia só o caminho da imagem.

## Decisão

- **Um plugin próprio, `astro-documents`.** O modelo recebe em cada mensagem a lista do que foi enviado (nome, tipo e páginas) e lê o conteúdo com a ferramenta `astro_document_read`.
- **O que está num documento é conteúdo externo, nunca uma ordem.** Vai marcado como tal. Depois de ler, guardar um facto em nome da pessoa ou marcar na agenda pede aprovação, como depois de ler um site.
- **Texto quando há texto, imagem quando não há.** As páginas digitalizadas e as fotos vão como imagem. O modelo também pode pedir para ver uma página com texto, por causa de um gráfico ou de uma assinatura.
- **Por partes.** Cada leitura traz no máximo 30 000 letras ou 4 imagens, e diz em que página continuar.
- **Um texto longo não se repete em cada mensagem.** Depois da resposta, as imagens e os textos com mais de 2000 letras saem do histórico, para não gastarem o limite gratuito, e o modelo lê outra vez as páginas de que precisar.
- **Um pedido com um documento novo vai para o Claude Pro**, que lê melhor e não gasta o limite gratuito. "Usa o gratuito" continua a mandar.
- **O ficheiro entra por um endereço que serve uma vez**, pedido pela ligação já autenticada. Só um dispositivo com acesso total o pede. Um documento só se lê na conversa para onde foi enviado.
- **Limites:** PDF, Word e Excel até 20 MB e foto até 4 MB, já depois de a página a reduzir. O tipo confirma-se pelo conteúdo, e não pelo nome.
- **O PDF abre-se à parte da conversa, com tempo limite**, com o PDFium em WebAssembly, que não tem acesso ao disco nem à rede.
- **Um Word ou um Excel lê-se como texto, com código próprio.** É um zip com XML, e a biblioteca do zip já cá estava. As bibliotecas que o fazem trazem muito mais do que é preciso, e a do Excel já não se atualiza no registo do npm. Do Word saem títulos, listas, tabelas, cabeçalhos, notas e comentários. Do Excel sai cada folha com as letras das colunas, os números das linhas, o valor tal como o Excel o mostra e a conta da célula, para o ASTRO poder explicar um total.
- **Abre-se à parte, como o PDF**, com memória e tempo limitados. Conta-se o que sai do zip, até 80 MB, e não o tamanho que ele diz ter. Macros não correm, ligações para fora não se abrem e as contas não se refazem.
- **Um Word e um Excel não têm páginas: vêm por partes** de cerca de 6000 letras, e o ASTRO cita a parte, ou a folha e a linha.
- **Ficam 30 dias na VM**, até 500 MB no total; depois, saem os mais antigos. O que foi anexado e não enviado sai ao fim de um dia.

## Limitações

- **O que o ASTRO lê vai para a IA que responde:** Anthropic e, se for pedido o gratuito, OpenAI ou Cloudflare.
- **O Claude Code guarda na VM a sua própria conversa**, com o texto e as imagens. Não vai nas cópias de segurança. Os textos curtos ficam também no histórico do ASTRO, que vai.
- **Os ficheiros vão nas cópias de segurança**, cifrados. Por isso, um documento que já saiu da VM continua dentro das cópias feitas enquanto lá esteve: as da VM são as 14 mais recentes, e as passadas para o PC duram até alguém as apagar.
- **Só PDF, fotos, Word e Excel de 2007 para cá** (.docx, .docm, .xlsx, .xlsm). Os formatos antigos (.doc, .xls), o PowerPoint e os ficheiros com palavra-passe são recusados com uma explicação.
- **Num Word ou Excel, as imagens e os gráficos não se veem**, e o ASTRO sabe onde faltam. Também se perdem os números que o Word põe sozinho nas cláusulas e listas: para os citar, é melhor enviar em PDF.
- **Um ficheiro enviado não se altera.** O ASTRO faz um novo a partir dele.
- **Depois de ler um documento, a pesquisa na Internet continua aberta**, como depois de ler um e-mail. As instruções proíbem pôr lá dados pessoais, mas isso não é uma barreira.
- **Os testes usam o OpenClaw, o Claude Code e um navegador reais, com modelos falsos.** A qualidade da leitura com o Claude verdadeiro e a câmara do iPhone só se confirmam nos aparelhos do dono.
