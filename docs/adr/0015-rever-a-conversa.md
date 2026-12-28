# 15. Rever a conversa para guardar o que faltou

**Estado:** aceite (2026-12-27)

## Contexto

O modelo guarda factos durante a conversa, mas às vezes deixa passar alguns. O dono aceitou gastar mais um pedido de IA por conversa para os apanhar.

## Decisão

- **A conversa acaba ao fim de 15 minutos sem mensagens** em nenhum dispositivo. Conversas seguidas são revistas num só pedido.
- **Só se revê o que a pessoa escreveu ou disse.** As respostas, os sites e os resultados de ferramentas ficam de fora, e as mensagens com mais de 1500 caracteres também, porque costumam ser textos colados. Assim, um texto malicioso não chega à memória por aqui.
- **Cada facto traz uma citação, e o ASTRO confirma que ela existe** nas mensagens. Sem isso, não guarda.
- **O facto fica como "deduzido"**, com confiança de 0,7. Nunca substitui um que a pessoa tenha dito e o modelo guardado na hora.
- **O pedido não tem ferramentas nem histórico.** Usa o modelo do dia a dia, com as mesmas reservas. É o plugin que passa à reserva: fora de uma conversa, o OpenClaw desistia quando a Cloudflare dizia que o limite do dia acabou. Com o gratuito esgotado, cada revisão gasta um pedido pequeno do Haiku, no plano Pro.
- **Se nenhum modelo responder, a conversa fica guardada** e volta a tentar-se de hora a hora, sem contar para o máximo do dia. Uma resposta que não se percebe repete-se até três vezes. Ao fim de 7 dias, desiste.
- **No máximo 12 revisões por dia**, para poupar o limite gratuito. Conversas muito curtas não contam nem gastam.
- **As mensagens apagam-se** assim que são revistas, e também quando a pessoa manda esquecer um facto, para ele não voltar. Se o mandar durante uma revisão, essa não guarda nada.

O OpenClaw tem uma função para isto, `runForkedTurn`. Não se usou porque repete a conversa inteira ao modelo e não funciona com o Claude Pro.

## Limitações

- Uma resposta curta a uma pergunta, como "sim", perde o sentido sem a pergunta, e não gera factos.
- Uma correção ("afinal mudei de casa") só se guarda durante a conversa, porque a revisão não substitui factos.
- A qualidade depende do modelo gratuito. Os testes usam um modelo falso.
