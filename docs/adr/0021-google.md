# 21. Calendário e e-mail ligados diretamente ao Google

**Estado:** aceite (2026-12-27)

## Contexto

O plano previa o n8n para as ligações a outros serviços. Para o calendário e o e-mail, o n8n guardaria as credenciais fora das autorizações do ASTRO e ocuparia memória da VM (o plano reservava cerca de 2 GB), sem poupar nenhum passo ao dono: o acesso ao Google cria-se da mesma maneira.

## Decisão

- **Um plugin próprio fala com as API do Google.** O n8n fica para quando houver um fluxo que precise dele. O dono escolheu isto a 2026-12-27.
- **Quatro permissões, e nenhuma apaga e-mail:** ver e criar eventos, ver a lista de calendários, ler e-mail e enviar e-mail.
- **Ler é de nível 1. Enviar é sempre de nível 2**, com aprovação de cada e-mail.
- **A aprovação mostra o e-mail inteiro.** O OpenClaw corta o pedido aos 512 caracteres. A página pede o resto ao plugin de autorização, e só o aceita se começar pelo texto que já mostrava. O que sai é o que foi mostrado.
- **"Para mim" é o endereço da conta (2026-12-30).** O modelo escreve "me", e o ASTRO troca-o pelo endereço que o Gmail dá, antes de pedir a aprovação: a pessoa vê o endereço verdadeiro. Um endereço que o Gmail recusaria volta ao modelo sem se perguntar nada. Antes, "me" só falhava depois de autorizado. O plugin de autorização pergunta a cada plugin como acertar a chamada (`packages/policy/src/prepare.ts`), porque decide antes de todos os outros.
- **Mudar e cancelar um evento é sempre de nível 2 (2026-12-30).** O pedido leva o título e a data que o calendário tem agora, e o plugin não mexe se já não forem esses: o que se autoriza é o que muda. Não pede o PIN porque "desfaz isso" o repõe durante uma hora ([decisão 35](0035-desfazer.md)). Só vale para eventos do calendário principal marcados pelo dono e sem convidados. Num evento que se repete, vale só para esse dia.
- **Criar um evento não pergunta quando só o dono falou na conversa.** Se ela já leu conteúdo de fora, pergunta.
- **O que outras pessoas escreveram é conteúdo externo:** todos os e-mails, e os eventos que não foi o dono a criar.
- **Só o dono.** Um dispositivo com acesso limitado nem vê as ferramentas, e as tarefas agendadas também não. O resumo da manhã e as tarefas recebem apenas os eventos do dia.
- **As credenciais ficam em `/etc/astro/google.env`**, só legível pelo root. O plugin retira-as do ambiente ao arrancar, para nenhum processo filho as receber.
- **Um envio sem resposta não se repete.** O ASTRO pede para confirmar na pasta Enviados, em vez de arriscar mandar duas vezes.
- **Um anexo abre-se a pedido (2026-12-30).** Passa a ser um [documento da conversa](0023-documentos-e-fotos.md), com as mesmas regras: só PDF, Word, Excel, JPEG e PNG, o tipo visto pelo conteúdo, aberto à parte e lido como conteúdo externo. A permissão de ler e-mail já o deixava, por isso não é preciso ligar a conta outra vez.
- **Enviar um documento mostra o nome e o número daquela versão.** O modelo diz "a carta", e o ASTRO troca-o por `Carta.docx [número]` antes de pedir a aprovação. Só sai essa versão, mesmo que o documento mude enquanto o pedido espera. Só se anexa o que é desta conversa ou o que o ASTRO fez.
- **Um e-mail com anexos vai pelo endereço de envio de ficheiros do Gmail**, até 18 MB. Sem anexos, nada mudou.
- **Os eventos de hoje e de amanhã estão sempre lidos (2026-12-29),** para responder logo: [ADR 42](0042-respostas-prontas.md).

## Limitações

- **O texto lido vai para a IA que estiver a responder** (OpenAI, Cloudflare ou Anthropic), fica no histórico da conversa e entra nas cópias de segurança cifradas.
- **Depois de ler um e-mail, a pesquisa na Internet continua aberta.** Um e-mail malicioso podia tentar que o modelo pusesse dados numa pesquisa. As instruções proíbem-no, mas isso não é uma barreira.
- **A permissão do calendário deixa mudar e apagar eventos.** O Google não tem uma só para criar. No plugin, só `astro_calendar_change` e o desfazer o fazem.
- **Não muda eventos com convidados, de outra pessoa ou de outro calendário, nem uma série inteira.**
- **Por voz, mudar e cancelar autoriza-se no ecrã**, porque só os e-mails se autorizam a falar ([decisão 26](0026-autorizar-por-voz.md)).
- **Não convida pessoas e só escreve para endereços sem acentos.**
- **O acesso acaba** se a palavra-passe do Google mudar ou se passar 6 meses sem uso. O ASTRO diz para ligar outra vez.
- **Um e-mail com anexos só se autoriza no ecrã**: em voz alta, a página ainda não os sabe ler.
- **Os testes usam um Google falso** com o plugin e o OpenClaw reais. O verdadeiro confirma-se na VM: `sudo astro google` só guarda as credenciais depois de o calendário e o Gmail responderem.
