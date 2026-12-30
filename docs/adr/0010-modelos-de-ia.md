# 10. Modelos de IA: gratuitos no dia a dia, Claude Pro para raciocínio

**Estado:** aceite (2026-12-27)

## Contexto

O dono tem o Claude Pro e não quer pagar outra IA. Pediu que respostas do dia a dia, casa e agenda usem modelos gratuitos, em sequência, e que o ASTRO passe sozinho para o Pro em análises, esquemas, aplicações, planilhas e outros trabalhos de raciocínio.

## Decisão

- **Dia a dia:** ChatGPT gratuito, depois Gemma 4 26B na Cloudflare, e só no fim o Haiku do plano Pro. Quando um se esgota ou recusa, o OpenClaw passa ao seguinte na mesma mensagem.
- **Raciocínio:** Claude Sonnet, sem reserva. Se o Pro chegar ao limite, o ASTRO diz que chegou, em vez de responder pior sem avisar.
- **A escolha é feita por regras**, no plugin `astro-models`. Perguntar a um modelo que modelo usar gastaria um pedido gratuito por mensagem. Na dúvida, fica o gratuito. "Usa o Pro" e "usa o gratuito" mandam sempre.
- **Perguntas que o gratuito erra vão para o Sonnet, até 30 por dia (2026-12-29).** As mesmas perguntas, com resposta certa conhecida, foram feitas ao Sonnet verdadeiro e a uma cópia local do Gemma:

  | Tipo de pergunta | Gemma (cópia local) | Sonnet |
  | --- | --- | --- |
  | Contas com vários números | 22 de 32 | todas |
  | Contas simples ou de um passo | 17 de 17 | todas |
  | Datas e horas | 13 de 14 | todas |
  | Lógica, incluindo contar letras | 10 de 16 | todas |

  O Sonnet acertou 45 de 45, quase sempre em 1 a 2 segundos. Por isso passam só três casos (`stumbles`, em `src/classify.ts`): perguntas de quanto ou quantos com três ou mais números, contar letras, e a pessoa dizer que a resposta está errada. Neste último o Gemma não falhou mais nos testes (11 de 12), mas é quem errou que ia responder outra vez. Charadas de lógica ficam de fora, porque não há palavras que as distingam. Pedidos de ação ficam no gratuito.
- **O limite de 30 protege o Pro, que é partilhado.** 38 perguntas, sem as ferramentas do ASTRO, coincidiram com uma subida de 4 pontos (50% para 54%) na janela de 5 horas, com outros trabalhos a gastar ao mesmo tempo: no máximo cerca de 0,1% por pergunta. Um pedido real leva mais texto e gasta mais: o registo da VM passou a dizer quanto ([decisão 49](0049-gasto-do-pro.md)). A conta fica guardada, recomeça à meia-noite da pessoa e aparece no relatório de sistemas. Muda-se em `extraPerDay`. Os trabalhos difíceis e "usa o Pro" não contam nem param no limite.
- **Nestas perguntas há reserva.** Gastas as 30, responde o gratuito. Se o Pro recusar, o gratuito responde à mesma pergunta, e o Pro fica de fora 10, 20 e depois 30 minutos só para elas. O OpenClaw não diz que o Claude Code recusou em `model_call_ended`; vê-se em `agent_end` e em começar outro modelo na mesma volta (`src/handover.ts`).
- **Um PDF ou uma foto vai para o Pro** ([decisões](0023-documentos-e-fotos.md)).
- **Um trabalho difícil continua no Pro.** Uma continuação curta, como "agora muda a coluna B", fica no mesmo modelo se vier nos 10 minutos seguintes. Eram 30, e pedidos curtos sem relação com o trabalho iam parar ao Pro. Mesmo assim, "quais são as notícias de hoje?" depois de uma comparação foi respondida pelo Sonnet na VM, e cada pergunta renovava o prazo. Desde 2026-12-29, uma pergunta completa que não aponta para o trabalho nem partilha palavras com ele vai para o gratuito e não renova nada. Na dúvida, e depois de um documento, fica no Pro.
- **Um modelo que recusa fica de fora** 10 minutos, depois 20 e, daí em diante, 30. Uma recusa por falta de quota custa cerca de 0,4 segundos na VM (medido a 2026-12-29; antes eram 3), por isso o gratuito volta até meia hora depois de o limite ser reposto. A meio de uma conversa, o Claude recebe o que já se disse e pesquisa com a mesma ferramenta (`tests/integration/memory/reserve.test.ts`). As correções do `steady.ts` e do `outcome.ts` não passam por ele: aí valem só as instruções.
- **O plano Pro entra pelo Claude Code**, o programa oficial da Anthropic, que o OpenClaw sabe usar. O Pro não dá chave de API.
- **O Claude Code não tem ferramentas próprias.** Só vê as do Gateway, que passam pela política, pela memória e pelas autorizações. Os testes pedem-lhe a consola, ficheiros e a Internet e confirmam que nada acontece.
- **A conversa passa de um modelo para o outro.** O OpenClaw não entrega ao Claude o que se disse antes com outro fornecedor, por isso o plugin junta as últimas mensagens, cortando as muito compridas. Acontece sempre que o Claude abre uma sessão nova, e nessa altura o registo diz `cli session history refused across auth boundary`: é normal, a conversa não se perde.
- **Poupar o limite gratuito.** O modelo não pensa antes de responder, escreve até 4096 tokens por resposta, e os títulos das conversas deixam de ser escritos por um modelo.
- **Ao modelo da Cloudflare vai só o que a mensagem precisa (2026-12-28).** Medido com a conta real: cerca de 10 000 tokens por pedido, uns 20 pedidos por dia. Metade eram instruções gerais do OpenClaw (programar, canais, a documentação dele) e quase tudo o resto era a lista de ferramentas. A tabela de preços da Cloudflare não dá desconto à parte repetida, por isso o que conta é o tamanho. O `astro-models` tira do pedido:
  - as partes das instruções do OpenClaw que não dizem respeito ao ASTRO, pelo título. Uma parte com título desconhecido fica;
  - as ferramentas pouco usadas, em conjuntos (`src/tools.ts`). Um conjunto vai se as palavras da pessoa o sugerem ou se foi usado há pouco. Senão, o modelo vê o nome dele e abre-o com `astro_tools_open`, na mesma resposta;
  - o contexto que acompanhou as mensagens antigas (memória, horas, agenda), porque o da atual o substitui.

  Um pedido simples passou de cerca de 50 000 para 14 300 caracteres. Nada disto é uma proteção: a política e as autorizações decidem cada ferramenta como antes, e as regras de segurança do ASTRO vão sempre. O Claude recebe tudo.
- **Aquecer (2026-12-28).** O primeiro pedido depois de arrancar demorava mais a preparar. O plugin `astro-models` prepara um pedido 5 segundos depois de arrancar e após 15 minutos sem uso, para-o antes do modelo e apaga essa conversa: não gasta quota nem fica guardado. Medido aqui, em 3 pares de arranques: 1,8 a 1,9 segundos em vez de 2,9 a 3,3. O ganho depois de muito tempo parado ainda não foi medido.
- **Responder depressa: Gemma 4 em vez de Qwen (2026-12-28).** O dono achou as respostas lentas. Na VM, com pedidos reais, o Qwen 3.8 27B levou 12 segundos por resposta: uns 4 a ler o pedido e o resto a pensar e a escrever. Com os mesmos pedidos inventados, uma vez cada um, na VM:

  | Modelo | 1.ª frase ou ferramenta | Neurons por pedido simples | Escolhas |
  | --- | --- | --- | --- |
  | Gemma 4 26B, sem pensar | 0,4 a 0,7 s (pedido pequeno), 0,4 a 2,2 s (grande) | cerca de 35 | certas em 12 de 12 |
  | PhoneLLM Mini | 0,2 a 1,0 s | cerca de 25 | disse que marcou um lembrete sem o marcar, e errou o dia da semana |
  | GLM 4.7 Flash | 1,0 a 1,6 s | cerca de 85 (grande) | errou o dia da semana |
  | Qwen 3.8 27B, sem pensar | 0,7 a 3,8 s (pequeno) | cerca de 175 | certas em 3 de 3 |

  O Gemma acertou a conta de dias em que o Qwen sem pensar falhava. O guião está em `/mnt/project-files/testes/rapidez/`. Nenhuma alternativa gratuita fora da Cloudflare serviu: o Groq aceita 8000 tokens por minuto, e as outras pedem cartão ou treinam com o que se escreve.
- **Uma resposta nunca acaba em "vou pesquisar" (2026-12-28).** Num pedido real, o Gemma disse que ia pesquisar e parou, e o dono teve de pedir outra vez. O `astro-models` (`src/steady.ts`) segura o princípio da resposta enquanto pode ser só uma promessa. Se for, pede ao modelo que faça o que disse; à segunda, obriga-o a usar uma ferramenta; à terceira, o ASTRO diz que não conseguiu. "Vou registrar" ou "vou lembrar" sem ter usado nenhuma ferramenta também conta. Uma resposta normal passa à medida que chega.
- **Um pedido sem uma primeira frase em 3 segundos faz-se outra vez (2026-12-29).** Fica o que tiver primeiro uma frase inteira ou uma ferramenta, e o outro pára. Gasta um pedido a mais nesses casos. Primeiro bastava o modelo começar, e na VM uma resposta de 105 tokens demorou 13 segundos sem isto dar por ela. O registo diz quanto demorou cada primeira frase, sem o que foi dito.
- **Chamadas coladas separam-se, e as marcas internas do Gemma não passam (2026-12-29).** Quando o modelo chama duas vezes a mesma ferramenta (notícias dos Estados Unidos e de Cuba), a Cloudflare manda as duas com o mesmo `index`. O OpenClaw junta-as por esse número, fica com dois JSON colados, recusa a resposta e repete-a três vezes. Depois passa ao modelo seguinte, e o gratuito fica 10 minutos de fora. O `src/mend.ts` volta a separá-las com os pedaços de texto que o OpenClaw entrega. Se uma vier mesmo incompleta, continua a ser um erro. O mesmo ficheiro tira marcas como `<|channel>`; se não sobrar nada, pede-se a resposta outra vez, sem repetir ferramentas.
- **Duas falhas do primeiro teste de voz verdadeiro (2026-12-30).** À pergunta "Como está o tempo para amanhã?", o Gemma respondeu só "...", e a voz não disse nada: uma resposta sem letras nem números conta agora como vazia, e pede-se outra. Uma conversa sobre autorizações que falava de "dados bancários" foi para o Claude como trabalho difícil, por causa da palavra "dados". A resposta demorou 22 segundos, e a frase seguinte seguiu o mesmo caminho e demorou 20. Os dados de uma pessoa (bancários, pessoais, móveis, do cartão) já não contam como trabalho.
- **Mais uma, do mesmo teste.** O Gemma disse "Guardei que…" sem guardar nada. O `src/steady.ts` segura agora esta resposta e devolve-a uma vez: quem diz que guardou tem de chamar a memória.
- **Dizer que fez, sem ter feito (2026-12-30, teste real da tarde).** O Gemma disse "Sincronizei os aparelhos" e "De nada, senhor. Já guardei" sem usar nenhuma ferramenta. "Sincronizei", "enviei", "marquei", "apaguei" e semelhantes, no começo de uma frase, precisam agora de uma ferramenta que tenha corrido bem nesta conversa. Se não houver, pede-se a ação uma vez. Se ele insistir e a pessoa o tiver mandado fazer, o ASTRO diz que não ficou feito. Não se corrige um texto escrito para outra pessoa nem o que se fez sem o modelo.
- **Uma chamada escrita como texto não se mostra nem se lê.** O Gemma imitou o histórico e escreveu `[tool call id=… name=…] {…}`. O texto corta-se aí, e pede-se a chamada a sério. O texto nunca se transforma numa chamada: podia ter vindo de um e-mail ou de uma página.
- **Uma resposta que já se ouviu e acaba em "vou procurar" continua.** O pedido volta ao modelo, e o que ele fizer entra na mesma resposta. Se essa tentativa falhar, fica a primeira.
- **Ao fim de três ferramentas falhadas de seguida, responde-se com o que há (2026-12-29).** Sem notícias para ler, o Gemma repetia as mesmas leituras seis vezes, quase 6 segundos. O pedido seguinte vai sem ferramentas e pede uma frase sobre o que não deu.
- **Quem diz se algo ficou feito é o resultado, e não o modelo (2026-12-29).** Com dois lembretes recusados, o Gemma disse que não conseguiu e acabou em "amanhã te lembro de ligar". O `src/outcome.ts` vê que mudanças falharam neste pedido. Enquanto houver uma por resolver, a resposta tem de dizer que não ficou feita, e nenhuma frase pode repetir o que falhou sem uma negação. Se falhar duas vezes, o ASTRO diz ele próprio que não ficou feito. Só nestes casos a resposta espera pelo fim antes de se ouvir. Marcar outra coisa não apaga o que foi recusado: cada tentativa só resolve o pedido que repete, e uma recusa só com as mesmas palavras. Explicar com as palavras do próprio erro ("o PC está desligado") também serve.
- **Um número no pedido já não esconde uma promessa (2026-12-29).** "Vou pesquisar aspiradores até 200 euros" passava por resposta. Outros "vou fazer" pedem-se uma vez, e a segunda resposta aceita-se. A ferramenta que abre conjuntos só oferece os fechados, porque o modelo gastava uma volta a abrir o que já tinha.
- **A conversa inteira não vai em cada pergunta (2026-12-28).** Numa conversa aberta há 12 horas, os pedidos tinham 11 a 16 mil tokens e o modelo demorava o dobro a começar. Vão as últimas 10 perguntas, até cerca de 12 mil letras, e dos resultados antigos das ferramentas só o começo. O resto continua guardado e procura-se com as ferramentas de conversas.
- **Preparar a resposta em menos de metade do tempo (2026-12-28).** Do envio até ao modelo, aqui, com 20 factos guardados: 728 ms antes e 322 ms depois; numa conversa comprida, 992 e 307 ms. Quase tudo era a reordenação da memória ([ADR 5](0005-factos-e-pesquisa.md)); o resto era o OpenClaw a procurar "skills" que o ASTRO não pode usar.
- **Ferramentas a menos.** O modelo lê a descrição de todas em cada pedido, e a de estado da sessão levava-o a uma segunda volta só para dizer as horas. A de perguntas (`ask_user`) era um terço desse texto e deixava a conversa presa, porque a página não a mostra: o ASTRO pergunta na própria resposta.

## Limitações

- **As regras falham às vezes.** Em 20 pedidos difíceis nunca vistos, acertaram 15; os outros 5 foram para o gratuito. Em 20 simples, acertaram todos.
- **As conversas gratuitas vão para a OpenAI ou para a Cloudflare.** Ao mudar para o Claude, as últimas mensagens vão também para a Anthropic, e vice-versa.
- **A OpenAI não garante o ChatGPT gratuito fora da aplicação dela.** Se recusar a conta, o comando di-lo e a sequência começa na Cloudflare.
- **O limite da Cloudflare é pequeno.** Pelas contas, dá para umas 200 mensagens simples por dia com o Gemma (com o Qwen eram 20). Falta confirmar com o uso real.
- **O Gemma é um modelo mais pequeno**, comparado só com 12 pedidos. Se errar mais no dia a dia, "usa o Pro" manda o pedido para o Claude.
- **A comparação com o Gemma não é exata.** A cópia local estava mais comprimida do que a da Cloudflare e pode errar mais. Na verdadeira, a 2026-12-30, acertou 4 de 6 contas. No uso normal essas vão para o Claude.
- **Reconhecer uma promessa é por palavras.** Uma dita de forma nova passa. O que falhar junta-se à lista e ao teste.
- **O modelo esquece o princípio de uma conversa muito longa.** Se a pessoa falar disso, tem de o procurar.
- **Um conjunto fechado depende de o modelo o abrir.** Se as palavras não o sugerem e o modelo não o abre, responde sem ele. Abrir custa mais uma volta.
- **A sessão do Claude não vai nas cópias de segurança.** Numa VM nova é preciso entrar outra vez.
- **Os testes usam serviços falsos** com o OpenClaw e o Claude Code reais. As contas só se confirmam na VM.
