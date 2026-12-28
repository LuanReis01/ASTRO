# 22. O ASTRO propõe melhorias, e o dono decide

**Estado:** aceite (2026-12-28) para a pesquisa, as propostas e a decisão. A passagem a código está em aberto (ver o fim).

## Contexto

O dono quer que o ASTRO se informe de novidades para ficar cada vez mais parecido com o JARVIS, lhas explique, e que nada seja feito sem ele aceitar ou pedir alterações. O que se lê na Internet pode trazer instruções maliciosas.

## Decisão

- **Plugin `astro-improvements`**, que pesquisa aos domingos às 10h e quando o dono pede, até três vezes por dia. A primeira pesquisa é às 10h seguintes à instalação.
- **As pesquisas estão escritas no código** e mudam de tema a cada semana. Nada do que o dono disse sai nelas.
- **As versões das peças** comparam-se com as do instalador, no npm. É um facto, não uma opinião do modelo.
- **Quem avalia é um modelo sem ferramentas.** O que uma página disser só pode mudar o texto de uma proposta. Com o Claude ligado, é o modelo de raciocínio, numa única chamada por pesquisa. Se o plano estiver esgotado, tenta-se mais tarde em vez de baixar de modelo.
- **O código confirma a resposta:** no máximo três propostas, completas, grátis segundo o modelo, e com uma fonte que a pesquisa devolveu mesmo. O texto perde ligações e formatação.
- **O ASTRO conta na última conversa** e envia um aviso. As propostas dizem o que há de novo, o que muda para o dono, o que se faria, os riscos e as fontes.
- **Aprovar é de nível 2:** a página mostra a proposta e os ajustes pedidos, e só o toque do dono a aprova. Recusar é de nível 1. Uma proposta recusada não volta com o mesmo título.
- **Nas outras conversas, o modelo só recebe os números das propostas à espera.** Ver o texto marca a conversa como tendo lido conteúdo externo.
- **`src/about.ts` diz o que o ASTRO já faz e o que não se propõe.** Atualiza-se quando ganha uma capacidade.

## Limitações

- A pesquisa devolve trechos, não páginas inteiras, e a qualidade das propostas depende do modelo. Quem as constrói tem de confirmar as fontes, a licença e o preço.
- "Grátis" é a leitura que o modelo faz da página. Não há barreira que o garanta.
- Os testes usam uma pesquisa e modelos falsos com o OpenClaw real.

## Em aberto: como uma proposta aprovada passa a código

| Opção | A favor | Contra |
| --- | --- | --- |
| **Tarefa do Claude Code na nuvem, chamada pelo ASTRO** (recomendada) | Trabalha numa máquina à parte, no repositório, com testes e um pull request. O código de acesso guardado na VM só serve para iniciar essa tarefa | Gasta o plano Pro. Exige que o dono crie a tarefa e guarde o código na VM. É uma função em pré-visualização |
| Issue no GitHub, com um token só para issues | Fica tudo registado no repositório | O token permite escrever e apagar texto em todos os issues, e continua a faltar quem os leia |
| O dono leva o texto ao projeto | Sem credenciais | Depende dele a cada vez |
| O próprio ASTRO altera o seu código na VM | Imediato | Recusada: a VM tem a memória e as contas, e um erro ou uma página maliciosa podiam mudar as regras que o limitam |

Em qualquer uma, a VM só muda pelo instalador, depois de os testes passarem.
