# 54. Ler, levar e apagar os dados da pessoa

**Estado:** aceite (2026-12-30)

## Contexto

O dono pediu para ler a memória sem depender de uma aplicação (com o Obsidian como hipótese), e para poder exportar e apagar os seus dados. A memória só se via na página, um facto de cada vez.

## Decisão

Três botões em **Memória**, na página. O modelo não tem como carregar neles.

**Cópia no PC**
- São ficheiros Markdown em `Memória do ASTRO`, na pasta do utilizador do Windows. Abrem em qualquer editor, e no Obsidian com as ligações a funcionar. O Obsidian não é preciso. As notas por memória e por assunto estão no [ADR 57](0057-mapa-da-memoria.md).
- Fica fora de Documentos, porque o OneDrive costuma levar essa pasta para a nuvem.
- **Vem desligada**, porque é texto simples no disco. Desligar apaga-a de lá.
- Só vai num sentido. Reescrever a memória a partir de ficheiros abria uma porta a quem lá escrevesse.
- O agente do PC só mexe em ficheiros com a marca do ASTRO na primeira linha. O que se esquece sai também do PC, na verificação seguinte.
- Imagens e HTML dos relatórios ficam sem efeito: abrir um ficheiro não pode ir buscar nada à Internet.

**Exportar tudo:** um `.zip` com a memória, as conversas, os documentos e os dados em JSON. Não leva chaves nem senhas.

**Apagar tudo:** pede o PIN.
- Um teste obriga cada tabela nova a dizer se é da pessoa ou do ASTRO.
- **As conversas apagam-se com o OpenClaw parado.** Medido: apagá-las por dentro (`sessions.delete`) deixa uma cópia comprimida no disco e na base de dados, não apaga a conversa principal, e o Claude Code guarda as que passaram por ele. A página deixa um pedido, o serviço reinicia, e `apagar-conversas.sh` cumpre-o antes de o abrir. O teste procura no disco uma palavra dita antes, e não a encontra.
- Se a memória não se conseguir apagar, não se apaga mais nada. O que falhar depois é dito na página.

## Limitações

- **As cópias de segurança cifradas ainda têm tudo**, até as 14 mais recentes serem outras (cerca de duas semanas). As que o dono guardou fora da VM só ele as apaga.
- Ficam os nomes dos aparelhos da rede, as contas ligadas, o PIN e as melhorias que o ASTRO encontrou sozinho. As que a pessoa pediu, e o que disse sobre as outras, levam-se na exportação e apagam-se.
- Se a conta ChatGPT estiver ligada, é preciso entrar nela outra vez depois de apagar tudo.
- Apagar tira os ficheiros do disco, mas não os sobrescreve.
- A exportação leva até 200 MB de documentos e diz quais ficaram de fora.
- A cópia no PC precisa do agente do Windows atualizado.
