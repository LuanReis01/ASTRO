# 24. O ASTRO propõe melhorias, e o dono decide

**Estado:** aceite (2026-12-28). O dono escolheu no mesmo dia como uma proposta passa a código. Alargado pela [decisão 53](0053-autodidata.md).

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
- **"Quais são as melhorias à espera?" responde-se sem o modelo**, com a lista da base de dados. A 30 de dezembro, o modelo gratuito inventou três.
- **O dono também pode pedir uma melhoria.** Fica registada com as palavras dele, tiradas da conversa pelo código, e não com um resumo do modelo. Se foi ele a pedir naquela volta, segue logo para quem a constrói ([decisão 53](0053-autodidata.md)). Sem essa prova, precisa do mesmo cartão.
- **`src/settled.ts` diz como acabaram as propostas tratadas fora do ASTRO**, já feitas ou postas de parte. Ao atualizar, o ASTRO fecha-as, avisa o dono uma vez e deixa de pedir aprovação. Quem junta uma melhoria, ou decide não a fazer, acrescenta-a lá.
- **`src/about.ts` diz o que o ASTRO já faz e o que não se propõe.** Atualiza-se quando ganha uma capacidade.

## Limitações

- A pesquisa devolve trechos, não páginas inteiras, e a qualidade das propostas depende do modelo. Quem as constrói tem de confirmar as fontes, a licença e o preço.
- "Grátis" é a leitura que o modelo faz da página. Não há barreira que o garanta.
- Os testes usam uma pesquisa e modelos falsos com o OpenClaw real.

## Como uma proposta aprovada passa a código

O ASTRO entrega-a a uma tarefa do Claude Code na nuvem, que o dono cria uma vez ([guia](../../infra/melhorias/ligar.md)).

- **O código de acesso só inicia essa tarefa.** Fica na VM, sai do ambiente do Gateway no arranque e vai nas cópias cifradas.
- **Quem manda é o texto que o dono colou na tarefa.** A melhoria chega marcada como dados não confiáveis, porque foi escrita a partir de páginas da Internet.
- **A tarefa nunca junta o pull request**, não tem conectores e não pode enfraquecer autorizações. Estas regras são texto, não uma barreira técnica: por isso o dono revê antes de juntar.
- **Um pedido, um trabalho.** O serviço não reconhece pedidos repetidos. O ASTRO marca a melhoria antes de a enviar e só repete quando é certo que não começou: limite atingido, serviço cheio ou sem ligação. Na dúvida, avisa e espera que o dono aprove outra vez.
- **`astro melhorias testar` não gasta o plano:** envia um texto maior do que o serviço aceita. Um código certo recebe o erro 400 e um errado o 401. É uma dedução da documentação. Se um dia o texto for aceite, começa por uma frase que manda a tarefa terminar logo.

**Primeira vez, a 30 de dezembro de 2026:** as três propostas antigas foram entregues em segundos. A do sherpa-onnx 2.0.4 acabou em 42 segundos, sem código nem pull request: a tarefa viu que a voz em uso não passa por essa peça. O ASTRO só sabe que a entregou. O fim vê-se no endereço da conversa, no GitHub ou em `src/settled.ts`.

As opções consideradas:

| Opção | A favor | Contra |
| --- | --- | --- |
| **Tarefa do Claude Code na nuvem, chamada pelo ASTRO** (escolhida) | Trabalha numa máquina à parte, no repositório, com testes e um pull request. O código de acesso guardado na VM só serve para iniciar essa tarefa | Gasta o plano Pro. Exige que o dono crie a tarefa e guarde o código na VM. É uma função em pré-visualização |
| Issue no GitHub, com um token só para issues | Fica tudo registado no repositório | O token permite escrever e apagar texto em todos os issues, e continua a faltar quem os leia |
| O dono leva o texto ao projeto | Sem credenciais | Depende dele a cada vez |
| O próprio ASTRO altera o seu código na VM | Imediato | Recusada: a VM tem a memória e as contas, e um erro ou uma página maliciosa podiam mudar as regras que o limitam |

Em qualquer uma, a VM só muda pelo instalador, depois de os testes passarem.
