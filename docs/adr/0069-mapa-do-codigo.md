# 69. O mapa do código, com o Graphify

**Estado:** aceite (2027-01-01)

## Contexto

O dono pediu para ligar o [Graphify](https://github.com/Graphify-Labs/graphify) ao Claude que desenvolve o ASTRO (`graphify claude install`). Faz um mapa do código na própria máquina, sem IA, sem chaves e sem custos.

Experimentado no commit 36341ba: 6179 pontos e 14505 ligações, em 7 segundos. Para `consumeApproval`, mostrou os mesmos ficheiros do que o `grep`. Não tem `astro_network` nem outro nome de ferramenta `astro_*`, e uma pergunta em português começou pelos ficheiros errados.

O comando de origem escreve três coisas: uma secção no `CLAUDE.md`, que manda usar o mapa antes de qualquer pesquisa; avisos em `.claude/settings.json`, com o caminho do programa na máquina onde correu; e espera que o mapa esteja na pasta.

## Decisão

- **Os avisos ficam, sem caminho fixo.** Se o Graphify não estiver instalado ou falhar, não fazem nada. Nunca recusam uma ferramenta: o modo `--strict` fica de fora.
- **A secção do `CLAUDE.md` é nossa.** Diz para que o mapa serve e que não substitui a pesquisa normal.
- **O mapa não entra no repositório.** São mais de 6 MB reescritos em cada mudança, com conflitos entre trabalhos em simultâneo. Refaz-se em segundos.
- **A instalação é à mão, em versão fixa.** Uma conversa na nuvem começa sem o Graphify, e só o instala se o mapa ajudar.
- **Só no desenvolvimento.** Não vai para a VM nem para o ASTRO.

## Alternativas

- **O comando tal e qual:** noutra máquina o caminho não existe e cada pesquisa dava um erro, e o texto mandava confiar num mapa sem as ferramentas.
- **Instalar no arranque de cada conversa:** atrasava todas, para algo de que poucas precisam.
- **Não o ligar:** era a recomendação do Claude. O dono preferiu tê-lo.

## Limitações

- O aviso do próprio Graphify está em inglês e sugere o mapa em vez do `grep`. Aparece no máximo cinco vezes por conversa, e o `CLAUDE.md` corrige-o.
- A versão do Graphify é fixa, mas as dependências dele não.

## Desfazer

`graphify claude uninstall`, ou à mão: apagar `.claude/settings.json`, a secção `graphify` do `CLAUDE.md` e a linha do `.gitignore`. Em cada máquina: `uv tool uninstall graphifyy` e apagar `graphify-out/`.
