# 40. Avisar quando chega um e-mail

**Estado:** aceite (2026-12-29)

## Contexto

O ASTRO só via os e-mails novos uma vez por dia, na [triagem da manhã](0034-triagem-do-email.md). "Me avise quando chegar um e-mail da Marta" não tinha resposta. A falta apareceu ao avaliar o n8n, que faria o mesmo com mais um serviço na VM e com as credenciais fora das [autorizações](0004-niveis-de-autorizacao.md).

## Decisão

- **Uma ferramenta do plugin do Google, `astro_mail_watch`:** ver, ligar e parar avisos, por quem escreve, por palavras do assunto, ou pelos dois.
- **Acaba com o primeiro e-mail**, a não ser que a pessoa diga "sempre que". No máximo 20 ligados.
- **Pergunta-se ao Gmail uma vez por minuto**, só pelo que chegou desde o pedido. Um aviso do próprio Google na hora pedia uma conta paga ou um endereço público na VM, que a [decisão 3](0003-acesso-so-pela-rede-privada.md) não permite.
- **Nenhum modelo lê o e-mail.** O remetente, o endereço e o assunto ficam na conversa para a pessoa ler, sem ligações nem formatação. O modelo não os recebe, e por isso não contam como conteúdo externo.
- **No telemóvel vai só quem escreveu**, porque o aviso aparece no ecrã bloqueado.
- **Ligar é de nível 1 e não pergunta.** Só procura no Gmail da pessoa e avisa-a a ela. Parar pergunta, se a conversa já leu conteúdo externo: um e-mail malicioso podia querer calar um aviso.
- **Guarda-se só o id dos e-mails já avisados.** Uma falha repete-se no minuto seguinte, sem escrever duas vezes.
- **"Desfaz isso" funciona** para ligar e para parar.

## Limitações

- O aviso demora até cerca de um minuto, mais o que o Gmail demorar a pôr o e-mail na pesquisa.
- Um nome é o que quem escreveu quiser. Por isso a conversa mostra também o endereço.
- Com o ASTRO parado, os avisos chegam quando ele voltar.
- E-mails no spam não contam.
- Os testes usam um Google falso com o OpenClaw real. O verdadeiro confirma-se na VM.
