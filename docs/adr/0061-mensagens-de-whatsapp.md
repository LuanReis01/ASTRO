# 61. Mensagens de WhatsApp

**Estado:** aceite (2026-12-31)

## Contexto

O dono quer dizer "manda uma mensagem à Ana a dizer que chego às oito". O WhatsApp não tem uma forma oficial e gratuita de um programa enviar mensagens pela conta pessoal de alguém.

## Decisão

- **O ASTRO escreve e a pessoa envia.** A ferramenta `astro_message` deixa a mensagem num cartão da página, com o texto e o número à vista. O botão abre o WhatsApp com tudo escrito, pelo endereço oficial `wa.me`. Funciona no iPhone e no PC.
- **Não pede autorização:** nada sai sem a pessoa carregar em enviar no próprio WhatsApp.
- **O número é opcional.** Só vai se a pessoa o disse ou se está na memória, e com o indicativo do país. Sem ele, o WhatsApp pergunta a quem enviar.
- **O cartão não fica guardado.** Está em memória, e com a conversa fechada desaparece ao fim de 15 minutos.

## Alternativas

- **Bibliotecas não oficiais, que imitam o WhatsApp Web:** enviavam sozinhas, mas violam as regras do WhatsApp e podem levar ao bloqueio da conta.
- **API oficial para empresas:** exige um número próprio e um método de pagamento.
- **O agente do PC a escrever no WhatsApp:** só com o PC ligado, e o ASTRO não escreve em aplicações.

## Limitações

- O ASTRO não sabe se a mensagem foi enviada nem lê as respostas.
- Não conhece os contactos do telemóvel.
- Se o Gateway reiniciar, o cartão desaparece. O pedido continua na conversa.
