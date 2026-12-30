# 28. PIN para o nível 3, pedidos por autorizar e paragem de emergência

**Estado:** aceite (2026-12-28) Os pedidos à espera também se ouvem e decidem por voz, menos os do nível 3: [decisão 48](0048-eu-autorizo.md).

## Contexto

O nível 3 (apagar dados, operações destrutivas ou financeiras, permissões) estava bloqueado por falta de um segundo fator. Um pedido sem resposta em 10 minutos perdia-se. A paragem de emergência só existia no terminal da VM.

## Decisão

**Um PIN de 6 números, escrito na página.** É gratuito, igual no PC e no iPhone, e não precisa do terminal.

- Verifica-se no servidor, que guarda só um resumo (scrypt). Ao fim de 5 enganos bloqueia 15 minutos, mesmo que o serviço reinicie.
- Nunca passa pela conversa, pelo modelo, pela voz nem pelos registos.
- Cria-se na primeira vez que for preciso. Mudá-lo pede o atual. Esquecido, apaga-se na VM com `sudo astro pin apagar`.
- Um "sim" de outra aplicação ligada ao OpenClaw, sem o PIN, não autoriza. A política volta a confirmar antes de a ferramenta correr.
- Apagar da memória e esquecer um procedimento passaram do nível 2 para o 3.

Ficaram de fora a chave de acesso (*passkey*), que se configura aparelho a aparelho, e a aplicação de autenticação, que obriga a ter o telemóvel à mão.

**Uma lista "Por autorizar".** Um pedido a que ninguém respondeu, por falta de tempo ou de uma página aberta, fica guardado 7 dias, no máximo 20. A página mostra-o por inteiro.

- Autorizar corre uma vez a chamada guardada, com os mesmos parâmetros, e o nível 3 pede o PIN na mesma. O modelo não a pode mudar.
- Não entram na lista os pedidos recusados, os de tarefas agendadas e de agentes, nem os que se interromperam.
- O aviso no telemóvel diz só que há um pedido, porque aparece no ecrã bloqueado.

**Uma paragem que se alcança sem terminal.** O botão "Parar tudo" e as frases "para tudo", "pare tudo" ou "parada de emergência", faladas ou escritas, param o ASTRO sem passar pelo modelo.

- Interrompe as respostas e os agentes a trabalhar, recusa todas as ferramentas e deixa de chamar o modelo. As tarefas agendadas e as pesquisas semanais esperam. Os lembretes continuam.
- Parar não pede nada. Voltar a ligar pede o PIN, se já houver um.
- `sudo astro travar` continua a existir, e é mais forte: para o serviço, e só se solta na VM.

**O modelo gratuito não abre páginas.** A auditoria do OpenClaw dava um aviso crítico: um modelo pequeno com ferramentas de internet e sem *sandbox*.

- Fechou-se a leitura de páginas a esse modelo (`astro_web_read`, antes `web_fetch`). Antes, chegava a ele se substituísse o Claude no agente de pesquisa.
- A pesquisa fica aberta, porque é do uso diário. Depois de ler conteúdo de fora, enviar, marcar, apagar e mexer em tomadas pede autorização, e nenhuma ferramenta corre comandos. Uma *sandbox* protege ficheiros e comandos, que aqui já estão fechados.
- O aviso ficou marcado como aceite só enquanto a pesquisa for a única ferramenta aberta. Se abrir outra, volta a crítico.

## Limitações conhecidas

- **O PIN prova que é o dono, não que o aparelho está limpo.** Quem controlar o navegador dele pode ler o que se escreve.
- **Quem tiver um aparelho já ligado pode criar o primeiro PIN.** Por isso convém criá-lo logo.
- **O PIN não vai nas cópias de segurança.** Numa VM nova cria-se outro.
- **"Para tudo" depende de a página estar a ouvir.** Com a voz desligada, usa-se o botão ou escreve-se.
- **O que já saiu não volta.** Um e-mail a ser enviado no instante da paragem pode seguir.
- **Depois de ler conteúdo de fora, o modelo ainda pode acender uma lâmpada, falar em casa e pesquisar**, sem perguntar.
