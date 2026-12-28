# 30. Triagem do e-mail todas as manhãs

**Estado:** aceite (2026-12-28)

## Contexto

O dono quer que o ASTRO diga de manhã que e-mails precisam dele e deixe as respostas escritas. A ideia vem do agente proativo do OpenJarvis (Apache 2.0). Não se usou código dele.

## Decisão

- **Uma vez por dia, entre as 6h30 e o meio-dia**, o plugin do Google lê até 15 e-mails por ler das últimas 24 horas, sem promoções nem redes sociais, e só o começo de cada um. Sem e-mails, não gasta nenhum pedido.
- **O modelo que os lê não tem ferramentas nem vê a memória.** Um e-mail malicioso só consegue mudar o texto que o dono vai ler.
- **O remetente e o assunto vêm do Gmail**, e não do modelo. Um e-mail que não exista é ignorado. Os endereços e as imagens saem do texto mostrado.
- **Nada se envia, apaga ou arquiva sozinho.** No OpenJarvis, o modelo que lê os e-mails também decide o risco de cada ação, e o que chama de trivial corre sem perguntar. Aqui, uma resposta pronta é só texto: enviá-la é de nível 2, como qualquer outra.
- **O resultado fica escrito na conversa, sem aviso no telemóvel**, porque a essa hora o dono pode estar a dormir.
- **Na primeira mensagem seguinte, o modelo só recebe números.** O conteúdo entra quando o dono pergunta, com `astro_mail_triage`, e a conversa passa a contar como tendo lido conteúdo externo. De outro modo, todos os dias começavam a pedir autorizações a mais.
- **Usa o Haiku do plano Pro**, e não o modelo gratuito: resiste melhor a instruções escondidas e poupa o limite diário da Cloudflare.

## Limitações

- O começo dos e-mails por ler vai para a Anthropic todas as manhãs.
- Um e-mail já lido noutro aparelho não aparece.
- Uma falha repete-se até três vezes. Depois, nesse dia não há triagem.
- A qualidade das escolhas e das respostas só se vê com os e-mails reais. Os testes usam um modelo e um Google falsos.
