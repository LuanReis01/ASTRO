# 25. Agentes de pesquisa, documentos e tarefas

**Estado:** aceite (2026-12-28)

## Contexto

A fase 5 pede agentes especializados, com o ASTRO a decidir quando usar cada um. O ASTRO já pesquisava, mas só lia os trechos dos resultados: abrir páginas ficou fechado (ver [decisão 4](0004-niveis-de-autorizacao.md)), porque um endereço escolhido por um modelo que vê a memória pode levar dados para fora. Também não tinha onde guardar uma lista de tarefas: a agenda só avisa a uma hora certa.

## Decisão

- **Cada especialista é um agente do OpenClaw à parte**, com instruções e ferramentas próprias. O de pesquisa só tem `web_search` e `astro_web_read`. O de documentos só lê os PDFs e as fotos que lhe entregam. O de tarefas só tem a lista. Nenhum vê a memória, o e-mail, o calendário ou as conversas.
- **O ASTRO principal diz onde está a sua identidade** (`entries.main.workspace`): com vários agentes, o OpenClaw deixa de usar a pasta comum e procurava-a noutro sítio.
- **A separação está em dois sítios:** a configuração não lhes mostra outras ferramentas e a política recusa-as (`packages/policy/src/agents.ts`). O ASTRO principal não pode abrir páginas.
- **O ASTRO chama um agente como chama uma ferramenta.** Escreve-lhe o pedido completo, espera e recebe um relatório. As instruções dizem quando usar cada um, e que os factos simples não precisam de agente.
- **O agente de pesquisa só abre endereços que alguém lhe mostrou:** os que a pessoa escreveu e os que apareceram, tal e qual, num resultado ou numa página já lida. Uma página maliciosa não consegue que ele componha um endereço com dados. Os endereços do relatório que não vieram de lado nenhum são retirados.
- **O agente de documentos só abre os que o pedido indica**, e só se forem da conversa de onde veio o pedido (ver [decisão 23](0023-documentos-e-fotos.md)). Uma ordem escondida num PDF chega a um agente que não consegue fazer mais nada. O ASTRO continua a poder ler ele próprio um documento, para perguntas simples.
- **Os relatórios de pesquisa e de documentos são conteúdo externo.** Depois deles, guardar na memória, criar eventos e mudar a lista passam a pedir aprovação, como depois de uma pesquisa.
- **A lista de tarefas fica na base de dados da memória** e entra nas cópias de segurança. Nada se apaga: uma tarefa conclui-se ou põe-se de parte. As de hoje e as atrasadas entram no resumo da manhã.
- **Os agentes usam sempre o Claude Pro.** São trabalhos de raciocínio. Se o plano se esgotar, o ASTRO diz, em vez de trocar por um modelo mais fraco sem avisar.
- **Um quarto agente, o de programação**, escreve e prova programas numa caixa isolada (2026-12-30, [decisão 47](0047-oficina.md)).
- **Cada trabalho tem limites:** 5 minutos, 8 pesquisas e 20 páginas na pesquisa, contando as que não abrem, 5 minutos e 20 leituras nos documentos, 3 minutos e 12 consultas nas tarefas, e 3 agentes ao mesmo tempo.
- **O agente corre em nome do plugin e não da mensagem.** Assim não herda a autoridade do dono, e pára quando este interrompe a resposta.
- **O agente pesquisa e lê páginas com uma só ferramenta, `astro_web_read`** (2026-12-30). Faz até 3 pesquisas e abre até 5 páginas ao mesmo tempo, já com as melhores dos resultados. Substitui o `web_fetch`, que abria uma página de cada vez mesmo quando o agente pedia várias juntas: na VM, com as primeiras páginas já lidas em 1,3 segundos, o agente ainda gastou mais 30, em 8 pesquisas e 13 páginas.
- **Uma página que não abre troca-se logo pelo resultado seguinte**, e nenhuma espera mais de 5 segundos. Com quatro já lidas, as outras só têm mais 1,5 segundos.
- **Um site que recuse a leitura (401, 403 ou 429) fica em paz durante 6 horas.** Não se contorna a recusa: lê-se outra fonte. Só se volta a tentar antes se a pessoa mandar o link.
- **Na pesquisa curta, o agente só pode voltar a procurar uma vez, e pensa com menos esforço** (`low` em vez de `medium`). Abrir as páginas ao mesmo tempo não chegou: na VM, o agente continuou a gastar 32 segundos, 30 deles do modelo, porque voltou a procurar duas vezes, leu 14 páginas e mesmo assim não confirmou os preços. Por isso leem-se logo até 8 páginas, o relatório tem até 200 palavras (300 a comparar) e o ASTRO responde em até 120. A pesquisa longa não muda.
- **O Claude não vê o `web_search` no agente de pesquisa**: gastava nele a única volta que tem. Fica para o modelo gratuito, que não abre páginas.
- **Cada preço traz o link da página onde foi lido.** Visto só no trecho da pesquisa, diz-se que está por confirmar, e entre opções parecidas recomenda-se a que tem o preço lido. São instruções, não uma barreira: dois pedidos iguais ainda podem recomendar aparelhos diferentes, porque as páginas que abrem mudam.
- **O agente continua com o Sonnet.** Com o Claude verdadeiro e as mesmas páginas inventadas, o Sonnet com `low` demorou 6 a 8 segundos, com `medium` 8 a 10, e o Haiku 10 a 17, porque pensa mais. As 16 respostas do Sonnet, com um esforço e com o outro, recomendaram o mesmo aspirador.
- **As primeiras pesquisas e páginas não esperam pelo agente.** O ASTRO escreve no pedido até 3 pesquisas. O plugin fá-las e abre até 8 das melhores páginas da mesma maneira, em 9 segundos no máximo, e o agente começa com isso lido. Antes, cada pesquisa e cada página custava uma ida e volta ao modelo. Valem as mesmas regras: só abre o que a pessoa escreveu ou o que veio da pesquisa, nunca a rede privada, conta para os limites do trabalho, e um modelo que não pode abrir páginas também não as recebe. As páginas não ficam uma a uma em `audit.jsonl`: o número está na linha do registo, com o tempo que levaram ("preparado em").
- **A conversa do agente apaga-se no fim.** Fica uma linha em `sudo astro registos` (agente, duração, ferramentas usadas, páginas lidas e sites que não abriram, sem o que se pediu) e cada ferramenta em `audit.jsonl`, com o nome do agente.

## Limitações

- **O pedido de pesquisa é escrito por um modelo que conhece a memória.** As instruções proíbem pôr nele dados pessoais, mas isso não é uma barreira. O mesmo já acontecia com as pesquisas.
- **O texto das páginas lidas vai para a Anthropic**, e a página vê o endereço da VM.
- **Só lê páginas públicas em texto.** As que dependem de JavaScript ou pedem entrada ficam por ler, e de cada página lê-se só o começo (12 000 caracteres, ou 8 000 quando são mais de duas).
- **Uma investigação gasta o plano Pro** mais do que uma pergunta normal. Falta medir quanto na conta real.
- **Os testes usam modelos, resultados e páginas simulados**, com o OpenClaw e o Claude Code verdadeiros. A qualidade dos relatórios só se vê na VM.
