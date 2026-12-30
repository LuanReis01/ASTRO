# 58. "O que você fez hoje?": um diário do que o ASTRO fez

**Estado:** aceite (2026-12-30)

## Contexto

O registo de segurança (`audit.jsonl`) diz que ferramenta correu e com que nível, de propósito sem dizer o quê. Serve para investigar, e não para responder a "o que você fez enquanto eu dormia?". O modelo, sem dados, só podia inventar.

## Decisão

- **Escreve-se o que mudou e o que se avisou,** com as palavras que "desfaz isso" já usava ("mover a.txt para b.txt"), mais os e-mails enviados e o que se desfez. Consultas não entram.
- **Responde-se sem o modelo,** como no [relatório de sistemas](0037-estado-do-astro.md): é imediato, não gasta quota e não aumenta os pedidos ao modelo. "A noite" começa às 22h.
- **Só com um "quando"** (hoje, ontem, esta noite, enquanto eu dormia). "O que você fez?" sozinho pode ser sobre a última resposta, e fica para o modelo.
- **Também se vê na página,** em **Estado**: hoje e ontem.
- **Fica na base de dados, 90 dias,** e não no registo do servidor, porque tem nomes e textos da pessoa. Vai nas cópias de segurança e em "Exportar tudo", e sai com "Apagar tudo".
- **O modelo sabe que a pergunta foi respondida, mas não recebe a lista:** um aviso pode trazer o assunto de um e-mail, que outra pessoa escreveu.

## Limitações

- Só há diário a partir desta versão.
- O que falhou não aparece. Os agentes contam só o que entregaram.
- Os lembretes ficam na agenda e na conversa, e não aqui.
- Se a base de dados não responder nesse instante, a ação faz-se e falta no diário.
