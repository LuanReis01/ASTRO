# 35. "Desfaz isso"

**Estado:** aceite (2026-12-28) Passou a desfazer também o que se guardou na memória ([decisão 48](0048-eu-autorizo.md)).

## Contexto

Quem se engana a pedir, ou é mal entendido, quer dizer "desfaz isso", e não lembrar-se de como as coisas estavam. A ideia vem do [Mark-LVIII](https://github.com/FatihMakes/Mark-LVIII), sem código dele, cuja licença não permite uso comercial.

## Decisão

- **Uma ferramenta, `astro_undo`, para todas as áreas.** Cada plugin, ao mudar alguma coisa, deixa numa lista comum do processo como se repõe. A ferramenta vive no plugin da agenda, que está sempre ligado.
- **Desfaz-se a última resposta inteira**, da última ação para a primeira: "apaga tudo" com três lâmpadas volta atrás de uma vez.

| Desfaz | Volta a |
| --- | --- |
| Aparelhos da casa, também os de uma rotina pedida | Ligado ou não, brilho, cor, temperatura, modo, abertura |
| Volume do PC ou de uma aplicação, janelas | Valor, tamanho e sítio que o agente leu antes de mudar |
| Ficheiros movidos | Nome e pasta de antes, sem substituir nada |
| Compromissos no Google Calendar marcados, mudados ou cancelados pelo ASTRO | O evento inteiro, como estava |
| Agenda, tarefas, vigias, temas de notícias | Marcado ou não, e cada campo mudado |

- **O que não se desfaz também entra na lista**, com o motivo: abrir ou fechar uma aplicação, ordens à Alexa, criar um ficheiro. Sem isso, "desfaz isso" desfazia a ação anterior, que não é a que a pessoa quer. Pela mesma razão, o modelo diz a área que espera desfazer, e o código recusa se for outra.
- **Criar um ficheiro não se desfaz sozinho**, porque apagar pede o PIN ([decisão 28](0028-autorizacao-reforcada.md)).
- **Depois de a conversa ler conteúdo externo, pergunta-se**, com a lista do que vai voltar atrás, exceto para lâmpadas, som e janelas. O que se autoriza é exatamente essa lista, mesmo que entretanto aconteça outra coisa. Sem resposta, o pedido não fica guardado para mais tarde.
- **Vale durante uma hora e perde-se ao reiniciar.** Mais tarde, "isso" já pode ser outra coisa.

## Limitações

- E-mails enviados, factos guardados na memória e definições não entram. O ASTRO di-lo.
- Uma rotina que correu sozinha, à hora marcada, não se desfaz.
- Efeitos especiais de uma lâmpada não voltam, só o brilho e a cor.
- Volume e janelas precisam do agente do PC desta versão. Com um mais antigo, o ASTRO diz que não sabe como estavam.
