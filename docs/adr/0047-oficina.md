# 47. Agente de programação e oficina isolada

**Estado:** aceite (2026-12-30). O dono escolheu, num cartão, que os programas corram numa caixa isolada na VM, e não no PC.

## Contexto

O plano inicial pede um agente de programação. O ASTRO já corria no PC as tarefas que o dono lá pôs ([decisão 27](0027-agir-no-pc.md)), mas não escrevia nem executava código. O dono não lê código: não pode rever cada programa antes de ele correr, por isso a segurança não pode depender disso.

## Decisão

- **Um agente novo, `programacao`,** só com a ferramenta `astro_code_run`. Escreve em Python ou JavaScript, executa, corrige e entrega o resultado. Tem 6 minutos e 10 execuções. Usa o Claude Pro, como os outros agentes ([decisão 25](0025-agentes.md)).
- **O ASTRO fala com ele por `astro_code`:** escrever, voltar a correr, ver o código e listar. Nunca executa código escrito na conversa principal. Tudo de nível 1, porque um programa não muda nada fora da oficina.
- **A oficina é um serviço do systemd que nasce para cada programa e desaparece no fim** (`astro-oficina@.service`). Não precisa de nada novo na VM além do Python do Ubuntu. Um contentor com Podman fazia o mesmo, com mais uma imagem para descarregar e atualizar.
- **O programa não vê nem alcança nada:**
  - sem rede nenhuma, nem para a própria VM, incluindo a base de dados;
  - a raiz é uma pasta vazia, onde só se montam o sistema e o Node, em leitura: as chaves, a memória, os documentos e as conversas não existem lá dentro;
  - um utilizador sem privilégios, diferente em cada execução;
  - uma pasta em memória de 64 MB, que desaparece no fim;
  - 30 segundos, 512 MB, um processador, 64 processos e dois programas ao mesmo tempo.
- **A oficina confirma que está fechada antes de executar.** Se vir as chaves, os dados do ASTRO ou uma rede, recusa. O systemd ignora em silêncio algumas proteções que não consegue aplicar, e uma primeira versão deste serviço ficou mesmo aberta: foi esta verificação que o mostrou.
- **Os documentos da conversa chegam ao programa como texto**, só os que o pedido indica.
- **O que um programa escreve é conteúdo externo:** pode vir de um documento. Depois dele, guardar na memória, marcar ou mudar a lista pede autorização.
- **Fica guardado o último programa que correu sem erros**, com o nome, na base de dados, que vai nas cópias de segurança. Cada mudança é uma versão nova, e "desfaz isso" volta à anterior.

## Limitações

- **Só a biblioteca padrão:** não há gráficos, nem ficheiros Excel ou imagens feitos por um programa. Para um documento há o `astro_document_write`.
- **Um programa não corre sozinho a uma hora marcada, não consulta a internet nem mexe no PC.**
- **O isolamento é o do Linux e do systemd, e não uma máquina virtual:** uma falha grave no núcleo podia abri-lo. As atualizações de segurança do Ubuntu são automáticas.
- **Um resultado pode estar errado sem dar erro.** O agente tem instruções para o confirmar por outro caminho, mas isso não é uma garantia.
