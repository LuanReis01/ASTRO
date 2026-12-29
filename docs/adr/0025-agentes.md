# 25. Agentes de pesquisa, documentos e tarefas

**Estado:** aceite (2026-12-28)

## Contexto

A fase 5 pede agentes especializados, com o ASTRO a decidir quando usar cada um. O ASTRO já pesquisava, mas só lia os trechos dos resultados: abrir páginas ficou fechado (ver [decisão 4](0004-niveis-de-autorizacao.md)), porque um endereço escolhido por um modelo que vê a memória pode levar dados para fora. Também não tinha onde guardar uma lista de tarefas: a agenda só avisa a uma hora certa.

## Decisão

- **Cada especialista é um agente do OpenClaw à parte**, com instruções e ferramentas próprias. O de pesquisa só tem `web_search` e `web_fetch`. O de documentos só lê os PDFs e as fotos que lhe entregam. O de tarefas só tem a lista. Nenhum vê a memória, o e-mail, o calendário ou as conversas.
- **O ASTRO principal diz onde está a sua identidade** (`entries.main.workspace`): com vários agentes, o OpenClaw deixa de usar a pasta comum e procurava-a noutro sítio.
- **A separação está em dois sítios:** a configuração não lhes mostra outras ferramentas e a política recusa-as (`packages/policy/src/agents.ts`). O ASTRO principal não pode usar `web_fetch`.
- **O ASTRO chama um agente como chama uma ferramenta.** Escreve-lhe o pedido completo, espera e recebe um relatório. As instruções dizem quando usar cada um, e que os factos simples não precisam de agente.
- **O agente de pesquisa só abre endereços que alguém lhe mostrou:** os que a pessoa escreveu e os que apareceram, tal e qual, num resultado ou numa página já lida. Uma página maliciosa não consegue que ele componha um endereço com dados. Os endereços do relatório que não vieram de lado nenhum são retirados.
- **O agente de documentos só abre os que o pedido indica**, e só se forem da conversa de onde veio o pedido (ver [decisão 23](0023-documentos-e-fotos.md)). Uma ordem escondida num PDF chega a um agente que não consegue fazer mais nada. O ASTRO continua a poder ler ele próprio um documento, para perguntas simples.
- **Os relatórios de pesquisa e de documentos são conteúdo externo.** Depois deles, guardar na memória, criar eventos e mudar a lista passam a pedir aprovação, como depois de uma pesquisa.
- **A lista de tarefas fica na base de dados da memória** e entra nas cópias de segurança. Nada se apaga: uma tarefa conclui-se ou põe-se de parte. As de hoje e as atrasadas entram no resumo da manhã.
- **Os agentes usam sempre o Claude Pro.** São trabalhos de raciocínio. Se o plano se esgotar, o ASTRO diz, em vez de trocar por um modelo mais fraco sem avisar.
- **Cada trabalho tem limites:** 5 minutos, 8 pesquisas e 12 páginas na pesquisa, 5 minutos e 20 leituras nos documentos, 3 minutos e 12 consultas nas tarefas, e 3 agentes ao mesmo tempo.
- **O agente corre em nome do plugin e não da mensagem.** Assim não herda a autoridade do dono, e pára quando este interrompe a resposta.
- **Uma página que não responda em 8 segundos troca-se por outra.** Na VM, uma só página presa gastou os 30 segundos do OpenClaw, metade de uma pesquisa.
- **As primeiras pesquisas e páginas não esperam pelo agente.** O ASTRO escreve no pedido até 3 pesquisas. O plugin fá-las e abre as 5 melhores páginas, tudo ao mesmo tempo e em 9 segundos no máximo, e o agente começa com isso lido. Antes, cada pesquisa e cada página custava uma ida e volta ao modelo. Valem as mesmas regras: só abre o que a pessoa escreveu ou o que veio da pesquisa, nunca a rede privada, conta para os limites do trabalho, e um modelo que não pode abrir páginas também não as recebe. Estas leituras não ficam uma a uma em `audit.jsonl`: o número está na linha do registo, com o tempo que levaram ("preparado em").
- **A conversa do agente apaga-se no fim.** Fica uma linha em `sudo astro registos` (agente, duração, ferramentas usadas, páginas lidas e sites que não abriram, sem o que se pediu) e cada ferramenta em `audit.jsonl`, com o nome do agente.

## Limitações

- **O pedido de pesquisa é escrito por um modelo que conhece a memória.** As instruções proíbem pôr nele dados pessoais, mas isso não é uma barreira. O mesmo já acontecia com as pesquisas.
- **O texto das páginas lidas vai para a Anthropic**, e a página vê o endereço da VM.
- **Só lê páginas públicas em texto.** As que dependem de JavaScript ou pedem entrada ficam por ler, e de cada página lê-se só o começo (12 000 caracteres).
- **Uma investigação gasta o plano Pro** mais do que uma pergunta normal. Falta medir quanto na conta real.
- **Os testes usam modelos, resultados e páginas simulados**, com o OpenClaw e o Claude Code verdadeiros. A qualidade dos relatórios só se vê na VM.
