# 10. Modelos de IA: gratuitos no dia a dia, Claude Pro para raciocínio

**Estado:** aceite (2026-12-27)

## Contexto

O dono tem o Claude Pro e não quer pagar outra IA. Pediu que respostas do dia a dia, casa e agenda usem modelos gratuitos, em sequência, e que o ASTRO passe sozinho para o Pro em análises, esquemas, aplicações, planilhas e outros trabalhos de raciocínio.

## Decisão

- **Dia a dia:** ChatGPT gratuito, depois Qwen 3.8 27B na Cloudflare, e só no fim o Haiku do plano Pro. Quando um se esgota ou recusa, o OpenClaw passa ao seguinte na mesma mensagem.
- **Raciocínio:** Claude Sonnet, sem reserva. Se o Pro chegar ao limite, o ASTRO diz que chegou, em vez de responder pior sem avisar.
- **A escolha é feita por regras**, no plugin `astro-models`. Perguntar a um modelo que modelo usar gastaria um pedido gratuito por mensagem. Na dúvida, fica o gratuito. "Usa o Pro" e "usa o gratuito" mandam sempre.
- **Um PDF ou uma foto vai para o Pro** ([decisões](0023-documentos-e-fotos.md)).
- **Um trabalho difícil continua no Pro.** Uma continuação curta, como "agora muda a coluna B", fica no mesmo modelo se vier nos 10 minutos seguintes. Eram 30, e pedidos curtos sem relação com o trabalho iam parar ao Pro.
- **Um modelo que recusa fica de fora** 10 minutos, e o dobro a cada nova recusa, até 2 horas. Na VM, voltar a tentar a Cloudflare com o limite do dia gasto atrasava a resposta cerca de 3 segundos. Por isso, o gratuito pode voltar até 2 horas depois de o limite ser reposto.
- **O plano Pro entra pelo Claude Code**, o programa oficial da Anthropic, que o OpenClaw sabe usar. O Pro não dá chave de API.
- **O Claude Code não tem ferramentas próprias.** Só vê as do Gateway, que passam pela política, pela memória e pelas autorizações. Os testes pedem-lhe a consola, ficheiros e a Internet e confirmam que nada acontece.
- **A conversa passa de um modelo para o outro.** O OpenClaw não entrega ao Claude o que se disse antes com outro fornecedor, por isso o plugin junta as últimas mensagens, cortando as muito compridas. Acontece sempre que o Claude abre uma sessão nova, e nessa altura o registo diz `cli session history refused across auth boundary`: é normal, a conversa não se perde.
- **Poupar o limite gratuito.** O Qwen pensa pouco e escreve até 4096 tokens por resposta, os pedidos vão para a mesma máquina da Cloudflare, onde a parte repetida sai mais barata, e os títulos das conversas deixam de ser escritos por um modelo.
- **Responder depressa.** O Qwen continua a pensar um pouco: sem isso, na VM, respondeu cerca de 1 a 3 segundos mais cedo, mas errou uma conta de dias ("daqui a dez dias"). O que se tirou foram ferramentas que não fazem falta, porque o modelo lê a descrição de todas em cada pedido, e a de estado da sessão levava-o a uma segunda volta só para dizer as horas. A de perguntas (`ask_user`) era um terço desse texto e deixava a conversa presa, porque a página não a mostra: o ASTRO pergunta na própria resposta.

## Limitações

- **As regras falham às vezes.** Em 20 pedidos difíceis nunca vistos, acertaram 15; os outros 5 foram para o gratuito. Em 20 simples, acertaram todos.
- **As conversas gratuitas vão para a OpenAI ou para a Cloudflare.** Ao mudar para o Claude, as últimas mensagens vão também para a Anthropic, e vice-versa.
- **A OpenAI não garante o ChatGPT gratuito fora da aplicação dela.** Se recusar a conta, o comando di-lo e a sequência começa na Cloudflare.
- **O limite da Cloudflare é pequeno**, na ordem das dezenas de respostas por dia. Falta medir com a conta real.
- **A sessão do Claude não vai nas cópias de segurança.** Numa VM nova é preciso entrar outra vez.
- **Os testes usam serviços falsos** com o OpenClaw e o Claude Code reais. As contas só se confirmam na VM.
