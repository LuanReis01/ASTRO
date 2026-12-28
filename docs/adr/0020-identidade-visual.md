# 20. Identidade visual: o eclipse

**Estado:** aceite (2026-12-27)

## Contexto

O dono pediu uma logo e uma animação de voz mais bem elaboradas. Viu três direções a mexer (Eclipse, Órbitas e Galáxia) e escolheu o Eclipse.

## Decisão

- **O símbolo é um eclipse**, com um ponto de luz na borda, e toma o lugar do O em ASTRO. Está em `app/Logo.tsx` e, para o ícone, em `app/icon.svg`. `icon-180.png` é o mesmo desenho, para o iPhone. As letras vêm da Jost (licença OFL), já em desenho: a página não carrega fontes.
- **A animação diz o que o ASTRO está a fazer.** À espera, o ponto de luz fica quase parado. A ouvir, o aro acende e a voz é puxada para o disco. A pensar, o ponto dá voltas. A falar, cada sílaba sai do disco em ondas.
- **No ecrã principal só está o ASTRO** (2026-12-28, pedido do dono: "igual ao Jarvis"). O eclipse enche a página, também durante uma conversa. À espera, a ouvir, a pensar e a falar não tem legenda: a luz diz o estado, e um leitor de ecrã continua a dizê-lo.
- **O que foi escrito abre-se em "Conversas", ao lado.** Lá estão a lista, o texto, a caixa de escrita, os anexos, o treino da voz, a Segurança e o "Parar tudo". O eclipse fica à direita, ou em cima no telemóvel. A escolha vale para a janela: ao recarregar fica como estava, e uma janela nova abre só com o ASTRO.
- **O que precisa da pessoa aparece sempre**, mesmo com as conversas fechadas: autorizações, contas por ligar, erros, falta de ligação e ASTRO parado. Com a escuta desligada há um botão para a ligar.
- **A página é sempre escura.** A luz do eclipse não se vê num fundo claro, por isso o tema claro foi retirado.
- **É um programa curto para a placa gráfica** (WebGL 2), em `app/eclipse.ts`, sem bibliotecas nem vídeos.

## Consumo

A página fica aberta o dia todo. À espera, desenha 20 imagens por segundo em vez de 60, e nunca mais de 900 pontos de lado. Com a página escondida, o navegador para a animação.

## Limitações

- **Sem WebGL 2** aparece a logo parada, e volta a legenda a dizer o estado.
- **Com "reduzir movimento"** ligado no aparelho, a imagem muda de estado mas não se mexe.
