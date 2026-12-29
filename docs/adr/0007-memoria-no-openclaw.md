# 7. Ligação da memória ao OpenClaw

**Estado:** aceite (2026-12-27)

## Contexto

A memória do ASTRO tem de servir todas as conversas e dispositivos, e não pode aprender ordens escondidas em conteúdo externo. O OpenClaw traz a sua própria memória, em ficheiros, e permite trocá-la por um plugin.

## Decisão

- **Substituir a memória nativa** pelo plugin `astro-memory`. A `memory-core` tem de ficar desativada, porque de outro modo continua a correr em segundo plano.
- **Recordar antes de cada resposta:** entram as preferências e os factos próximos da mensagem, identificados como dados e não como instruções. Factos de origem externa só aparecem numa pesquisa explícita.
- **Só o dono:** quem não é dono não vê a memória nem as suas ferramentas.
- **Conversa exposta:** uma conversa em que correu qualquer ferramenta que não seja do próprio ASTRO fica marcada na base de dados, tal como uma que pesquise factos de origem externa. A partir daí, guardar ou corrigir algo como dito pelo utilizador exige aprovação, a não ser que o facto só tenha palavras que ele disse nas últimas mensagens, com a mesma negação (2026-12-28): já o disse uma vez, e confirmar outra vez atrasava a resposta 14 segundos. A marca só sai quando a conversa recomeça. Uma conversa copiada de outra, o que as aplicações oficiais do OpenClaw permitem, conta sempre como exposta: traz o texto da original com outro identificador (2026-12-29).
- **Esquecer é de nível 2:** pede confirmação de cada vez e mostra o facto. O nível 3 está bloqueado por agora, e impediria apagar dados pessoais.
- **Aprovação de uso único:** a ferramenta só escreve em nome do utilizador, ou apaga, com a prova da aprovação daquela chamada.
- **Sem base de dados, o ASTRO responde na mesma**, sem recordar, e o erro fica registado.

## Na VM

- **PostgreSQL 16 do Ubuntu**, com correções de segurança automáticas. Não abre portas: o acesso é por socket local e pelo utilizador do sistema, sem palavras-passe.
- **Os modelos e a identidade são do `root`.** O serviço lê-os e não os altera.
- **A memória entra nas cópias cifradas.** Repor uma cópia enche primeiro uma base nova e só depois troca. Se algo falhar, fica a anterior.
- **Os modelos abrem no arranque.** Abri-los para o Gateway durante vários segundos. Na primeira mensagem, isso fazia falhar a ligação à base de dados e a resposta saía sem memória.

## O que os testes com um Gateway real mostraram

- Um pedido de aprovação feito por uma política de confiança tem de indicar `pluginId`. Sem ele, o Gateway recusa-o e nada de nível 2 pode ser aprovado.
- `tools.toolSearch` tem de ser `false`. Por omissão, o modelo só chega à maioria das ferramentas por `dispatch_action`, que a política recusa.
- O Gateway só trata como dono um dispositivo emparelhado com acesso **Full**. Com acesso **Limited**, a memória não está disponível.
- As aprovações exigem uma aplicação ligada que as saiba mostrar. Pela linha de comandos e pela API HTTP são recusadas.

## Limitações

- **A pesquisa Web nativa de alguns modelos não passa pelos plugins**, por isso não marca a conversa. Por isso a configuração fixa um fornecedor que passa (ADR 17).
- **Quando o OpenClaw resume uma conversa longa**, não há uma passagem extra para guardar factos. Conta o que o agente guardou durante a conversa.
- **Falta validar na VM**, com o iPhone e o computador reais.
