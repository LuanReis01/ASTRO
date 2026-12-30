# 13. Avisos no telemóvel e no PC com a página fechada

**Estado:** aceite (2026-12-27)

## Contexto

Um lembrete que só se vê com a página aberta serve de pouco. O OpenClaw tem avisos próprios, mas só para a sua interface e as suas aplicações, e não os oferece aos plugins.

## Decisão

- **Web Push, enviado pelo `astro-agenda`.** É o sistema de avisos dos próprios navegadores. É gratuito, não precisa de conta nem de aplicação nova, e funciona no Chrome, Edge, Firefox e Brave, e no iPhone a partir do ícone no ecrã principal.
- **A biblioteca `web-push`** trata da cifra e da assinatura. É a mesma que o OpenClaw usa.
- **O texto vai cifrado até ao navegador.** A Apple, a Google, a Microsoft ou a Mozilla entregam o aviso, mas só veem que houve um, a que horas e para que dispositivo.
- **A VM só envia para esses quatro serviços**, por HTTPS. O endereço vem da página, e sem lista podia servir para pôr a VM a falar com outra máquina.
- **Só um dispositivo aprovado recebe.** Isso confirma-se em cada envio, e retirar um na VM corta-lhe também os avisos.
- **A chave e as inscrições ficam no PostgreSQL**, e por isso sobrevivem à mudança de VM. A chave nunca sai de lá.
- **O aviso não substitui a mensagem.** Primeiro escreve-se na conversa, e só depois se avisa. Se o aviso falhar, o lembrete continua lá.
- **Uma página que esteja a ouvir a palavra ASTRO diz o aviso em voz alta**, na primeira pausa da conversa ([decisão 59](0059-conversa-que-nao-para.md)).

## Limitações

- No iPhone é preciso abrir a página no Safari, "Adicionar à Tela de Início" e abrir pelo ícone. O Brave do iPhone não cria essas aplicações. O sistema trata-o como outro navegador, e pede nova aprovação com `sudo astro aprovar`.
- O Brave no PC só recebe com "Usar serviços do Google para mensagens push" ligado nas definições.
- Com o dispositivo sem rede, o aviso espera até 24 horas.
- Os testes usam um navegador real, mas simulam o serviço de avisos. A entrega pela Apple e pela Google só se confirma nos aparelhos.
