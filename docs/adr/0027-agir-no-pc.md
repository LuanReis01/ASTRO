# 27. Agir no PC, com uma lista fechada de ações

**Estado:** aceite (2026-12-28)

## Contexto

O ASTRO deve trabalhar com ficheiros, aplicações e tarefas do PC do dono, e acordá-lo. O PC pode estar desligado, e o modelo lê conteúdo de fora que o pode manipular. Uma linha de comandos, ou cliques livres, dariam a esse conteúdo o PC inteiro.

## Decisão

- **Uma lista fechada de ações**, na ferramenta `astro_pc`. Não há comandos livres, cliques nem escrita dentro de aplicações.

| Nível | Ações |
| --- | --- |
| 1 | Estado, [saúde do PC](0036-saude-do-pc.md), listar e procurar ficheiros, ler texto, abrir, fechar uma aplicação, volume (geral ou de uma aplicação) e música, mudar uma janela, bloquear |
| 2, com autorização | Criar um ficheiro de texto, mover ou mudar o nome, correr uma tarefa, suspender, reiniciar, desligar |
| 3, reforçada | Mandar para a Reciclagem |

- **Uma janela muda-se pelo nome da aplicação**, através do próprio Windows, e não com teclas, que iriam parar à janela errada. Depois de cada mudança, o agente confirma no Windows e, se a janela não ficou como pedido, di-lo. "Esta janela" é a que está à frente, sem contar com a página do ASTRO.
- **O PC decide o que está autorizado.** As pastas, as aplicações, os sites e as tarefas estão num ficheiro do próprio PC, que nenhuma ação consegue alterar. Mesmo com a VM comprometida, o agente recusa o resto.
- **Nada se perde.** Criar e mover nunca substituem, a extensão não muda, e apagar é sempre mandar para a Reciclagem. Fechar é como carregar no X: a aplicação ainda pergunta se é para guardar.
- **Abrir só o que não é um programa.** Um ficheiro abre-se pela extensão (documentos, imagens, som, vídeo). Programas só pela lista, sem parâmetros. Consolas e ferramentas de administração não entram nela.
- **Uma tarefa é um guião que já está no PC**, posto lá pela pessoa. O ASTRO diz só o nome.
- **Listar e ler contam como conteúdo externo**, como um e-mail.
- **Agente próprio, em PowerShell.** Vem com o Windows, não precisa de administrador e lê-se inteiro. É sempre ele a ligar para a VM, por isso nada escuta no PC.
- **Um PC regista-se sem código** se for da conta Tailscale do dono, como na [decisão 18](0018-entrar-sem-codigo.md). A chave fica cifrada na conta do Windows; na VM fica só a impressão digital.
- **Nada fica à espera de um PC desligado.** Um pedido antigo cumprido horas depois seria uma surpresa.

## Alternativas

- **OpenClaw Companion:** corre comandos livres e lê qualquer ficheiro. Continua a servir só para [ver o ecrã](0014-ecra-do-pc.md).
- **Um nó OpenClaw próprio:** exigia instalar o Node no PC e pôr o Gateway a aceitar comandos novos.

## Acordar o PC

**Fica de fora.** O sinal de Wake-on-LAN tem de sair de dentro de casa, e com o PC a dormir não há lá nada que o ASTRO comande. A placa de rede do PC aceita o sinal.

- **Router Vodafone:** não encontrámos documentação de que o envie, e comandá-lo exigiria guardar a sua palavra-passe.
- **Alexa:** a Amazon permite que um Echo o envie, mas não em português ([idiomas](https://developer.amazon.com/docs/alexaplus/device-apis/list-of-interfaces)), e só através de uma *skill* de terceiros.
- **Um Raspberry Pi** resolvia, mas é uma compra.

Por isso, suspender e desligar pedem autorização: depois, só a pessoa o volta a ligar.

## Limitações

- O texto de um ficheiro lido vai para o modelo de IA que responde.
- Só lê ficheiros de texto. Um PDF envia-se pela página.
- Quem entrar na conta Windows do dono pode mudar a lista.
- Baixar o som do navegador onde a página do ASTRO está aberta baixa também a voz dele.
- O volume por aplicação só vê o que toca na saída de som predefinida.
- Há um só PC. Registar outro substitui-o.
- Suspender, bloquear, reiniciar e desligar não têm teste automático.
