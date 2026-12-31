# Que dados vão para que serviço

O que sai da VM, para quem e porquê. Tudo é gratuito ou já faz parte do Claude Pro do dono. Quem mudar um destes serviços muda também esta página.

| Serviço | O que recebe | Porquê | Decisão |
| --- | --- | --- | --- |
| Cloudflare Workers AI (Gemma) | A mensagem, a conversa recente e o contexto que vem ao caso: memória, agenda, e-mails ou ficheiros que se pediu para ler | Responder no dia a dia | [10](adr/0010-modelos-de-ia.md) |
| Anthropic (Claude Pro) | O mesmo, nos pedidos difíceis e nos documentos e fotos. As melhorias pedidas ao Claude na nuvem levam as palavras do pedido | Raciocínio, e reserva dos outros | [10](adr/0010-modelos-de-ia.md), [53](adr/0053-autodidata.md) |
| OpenAI (ChatGPT) | O mesmo que a Cloudflare, só se a conta estiver ligada | Responder no dia a dia | [10](adr/0010-modelos-de-ia.md) |
| Google Calendar e Gmail | Os compromissos e os e-mails que se autorizam, com os anexos | É a conta do dono | [21](adr/0021-google.md) |
| Parallel | O texto de cada pesquisa. Pode guardá-lo e usá-lo para melhorar o serviço | Pesquisar na Internet | [17](adr/0017-pesquisa-na-internet.md) |
| Google Notícias | Os temas seguidos ou pedidos | Notícias | [33](adr/0033-noticias.md) |
| Frankfurter | Os códigos das duas moedas. O valor a converter não sai | Cotações | [63](adr/0063-cambio-e-temporizadores.md) |
| Open-Meteo | O nome da cidade e as coordenadas dela, nunca as da pessoa | Previsão do tempo | [29](adr/0029-tempo-e-vigias.md) |
| Sites que se vigiam ou leem | Um pedido vindo do endereço da VM | Preços, páginas e pesquisas longas | [29](adr/0029-tempo-e-vigias.md), [25](adr/0025-agentes.md) |
| Tuya (Smart Life) | As ordens aos aparelhos. Dela vêm também os estados e a imagem das câmaras | Luz, tomadas e câmaras | [22](adr/0022-casa.md), [55](adr/0055-cameras.md) |
| Amazon (Alexa) | As ordens e o texto que se manda dizer | Falar e tocar pelas colunas | [22](adr/0022-casa.md) |
| Serviço de avisos do navegador (Apple, Google ou outro) | O texto do aviso, cifrado: só o aparelho o lê | Avisos no telemóvel e no PC | [13](adr/0013-avisos.md) |
| Tailscale | Que aparelhos estão na rede privada. O tráfego vai cifrado | Chegar à VM sem a abrir à Internet | [3](adr/0003-acesso-so-pela-rede-privada.md) |
| Oracle Cloud | É onde está a VM, com todos os dados | Servidor | [6](adr/0006-instalacao-na-vm.md) |
| GitHub | Nada da pessoa. A VM pergunta se há uma versão nova | Atualizações | [24](adr/0024-autodesenvolvimento.md) |

## O que não sai

- **A voz.** Ouve-se, passa a texto e fala-se na VM. O áudio não se guarda.
- **A localização.** As coordenadas ficam em memória até 10 minutos. O nome da terra é que segue no pedido ([48](adr/0048-onde-a-pessoa-esta.md)).
- **O que distingue a voz do dono,** para aprovar falando, e o PIN. Ficam na VM ([48](adr/0048-eu-autorizo.md), [28](adr/0028-autorizacao-reforcada.md)).
- **As senhas.** O ASTRO não as pede e recusa-se a usar dados bancários.
- **O registo do servidor** diz o que correu, quanto demorou e o que falhou. O texto dos pedidos e das respostas não se escreve lá de propósito.

## Levar ou apagar

Na página, **Memória**: **Exportar tudo** e **Apagar tudo** ([54](adr/0054-dados-da-pessoa.md)). O que já foi enviado a um serviço externo segue as regras desse serviço, e apagar aqui não o apaga lá.
