# 14. Ver o ecrã do PC, só a pedido

**Estado:** aceite (2026-12-27)

## Contexto

O dono quer dizer "olha para o meu ecrã" e perguntar sobre o que lá está. Não quer, nesta fase, que o ASTRO clique ou escreva nas aplicações.

## Decisão

- **A imagem vem do OpenClaw Companion**, a aplicação oficial do OpenClaw para Windows. A página do ASTRO não serve: o navegador exige um clique e uma escolha de janela em cada partilha.
- **Uma ferramenta própria, `astro_screen_look`**, que só sabe pedir uma imagem. As ferramentas do OpenClaw para o PC, que também correm comandos e controlam o rato, continuam fechadas.
- **O Gateway recusa tudo o resto que o PC ofereça.** O Companion também corre comandos, lê ficheiros e usa a câmara. Esses comandos estão em `gateway.nodes.commands.deny`, mesmo que alguém os ligue no PC.
- **Só com um pedido da pessoa.** Uma regra fixa confirma que a mensagem dela fala do ecrã. Se não falar, aparece um pedido de autorização. O modelo não decide isto, porque um texto malicioso o pode convencer. Uma tarefa agendada nunca olha.
- **O que está no ecrã é conteúdo externo.** Depois de olhar, guardar um facto em nome da pessoa ou marcar na agenda pede aprovação, como depois de ler um site.
- **A imagem não fica no histórico do ASTRO.** Serve para a resposta e é substituída por uma nota.
- **Até 1600 pontos de largura, em JPEG.** Chega para ler texto e poupa o limite gratuito.

## Limitações

- A imagem inteira vai para a IA que responde: OpenAI, Cloudflare ou Anthropic.
- Quando responde o Claude, o Claude Code guarda na VM a sua própria conversa, com a imagem. Não vai nas cópias de segurança.
- Sem a base de dados da memória, o ASTRO não olha: não teria onde registar que a conversa leu conteúdo externo.
- Uma continuação como "e agora?" pede autorização, porque a regra não vê ali um pedido para olhar.
- Os testes usam um OpenClaw real e um PC simulado. O Companion verdadeiro só se confirma no PC do dono.
