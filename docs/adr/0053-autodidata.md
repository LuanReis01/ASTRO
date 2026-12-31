# 53. O que o ASTRO ainda não sabe fazer, pede

**Estado:** aceite (2026-12-30). Alarga a [decisão 24](0024-autodesenvolvimento.md).

## Contexto

A 30 de dezembro o dono pediu para ver uma câmera. O modelo gratuito respondeu "não tenho como mostrar imagens" e parou aí. O dono quer que um pedido assim siga sozinho para o Claude Code, e que o ASTRO o avise e o cumpra quando a função existir.

## Decisão

- **Quem repara é o código, e quem decide é o modelo.** Quando a resposta diz que não sabe fazer (`openclaw-models/src/lacks.ts`), e nenhuma ferramenta falhou nessa volta, pergunta-se ao modelo se falta uma função. A frase já se ouviu, por isso ninguém espera por isto. Falhas, contas por ligar, PIN, dúvidas e recusas não contam.
- **Segue sem cartão**, como o dono pediu, mas só com provas de que foi ele a pedir naquela volta. Se nela se leu texto de fora, volta a haver cartão. No máximo três por dia. Uma proposta nascida da Internet precisa sempre do cartão.
- **Vão as palavras dele**, e só as mensagens que falam do assunto e a última. O título é do modelo.
- **O mesmo pedido não segue duas vezes.** Títulos parecidos levam ao que já existe, e o modelo pode dizer que é outra coisa.
- **O ASTRO não promete que é rápido.** Diz que já está a tratar disso e que pode levar horas.
- **O plano do Claude manda.** Perto do limite, o pedido fica guardado e segue quando renovar.
- **Quando a função chega à VM**, a entrada em `settled.ts` fecha o pedido. O ASTRO avisa, repete o que ele tinha pedido e pergunta se o faz agora. Basta "sim". Não o faz sozinho: horas depois, mostrar uma câmera ou enviar algo pode já não ser o que ele quer, e o trabalho em segundo plano não tem as permissões dele.
- **Quem constrói acrescenta essa entrada** no mesmo pull request, também quando conclui que não se deve fazer. A ordem vai em cada pedido (`ao_acabar`).

## O caminho até à VM

O dono escolheu a 30 de dezembro **um sim por cada atualização**. Recusadas: instalar tudo sem ninguém aprovar, porque um erro chegaria ao e-mail, à casa e ao PC; e ficar como estava, porque depende do PC ligado.

1. O Claude na nuvem deixa um pull request em rascunho. Outro Claude, no projeto, revê-o, testa-o e junta-o.
2. Quando uma versão está pronta para o dono, junta-se uma mudança a `infra/host/novidades.json`, que diz por palavras simples o que muda. Só isso faz o GitHub construir o pacote no `main` e prová-lo em x86_64 e ARM64.
3. A VM procura de meia em meia hora ([guia](../../infra/melhorias/atualizar.md)). Só aceita o pacote de uma corrida do `main` em que tudo passou, com a soma que o GitHub indica, e mais novo do que o instalado.
4. O ASTRO conta o que muda. Instalar é de nível 2, e a autorização leva o nome e a versão exata.
5. Antes de mudar, o root guarda a memória, a configuração e as conversas. Se a versão nova não arrancar com a política ativa, repõe tudo e o pacote anterior, e não volta a oferecer essa versão. A volta não precisa de rede: usa o que já está na máquina. Antes, se a rede faltasse a meio, a volta também falhava e o ASTRO ficava parado.

- **O código do GitHub só lê o que o Actions produz**, é do root, e o ASTRO não o vê.
- **O ASTRO não instala nada:** deixa um pedido, e o root só o cumpre se for a versão que ele próprio descarregou e confirmou. Um ASTRO enganado conseguiria, no pior caso, instalar uma versão já revista.
- **A confiança está no `main`.** Quem lá puder juntar código pode pô-lo na VM, como já acontecia com o instalador. O sim do dono e a revisão são a barreira.

## Limitações

- O modelo gratuito verdadeiro ainda não foi medido nesta decisão. Os testes usam um modelo falso com o OpenClaw real.
- Um "não consigo" dito de forma que o código não conhece passa despercebido. Pedir "adicione isso" continua a servir.
- Cada pedido gasta do plano Pro como uma conversa grande.
- Cada versão gasta minutos gratuitos do GitHub, por isso juntam-se várias melhorias numa só. Até 1 de janeiro não há minutos, e a VM continua a ser atualizada pelo PC.
- Voltar atrás não desfaz atualizações do Ubuntu nem a versão do Home Assistant.
- Se a VM se desligar a meio de uma atualização, ninguém a acaba sozinho. O que se guardou fica em `/var/lib/astro-atualizar/ponto`.
