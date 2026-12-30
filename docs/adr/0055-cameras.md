# 55. Ver as câmaras do Smart Life na página

**Estado:** aceite (2026-12-30). O dono pediu-o ao ASTRO e aprovou-o como melhoria.

## Contexto

O dono pediu para cadastrar e reconhecer aparelhos novos e ver o que as câmaras estão a gravar. Os aparelhos novos já entram sozinhos ([decisão 22](0022-casa.md)) e os da rede já são reconhecidos ([decisão 43](0043-rede-de-casa.md)). Faltavam as câmaras, que só apareciam pelo nome, como aparelhos que o ASTRO não controla.

## Decisão

- **Só câmaras do Smart Life (Tuya),** pela integração oficial do Home Assistant, que já está instalado (licença Apache 2.0). Não há conta, serviço, peça ou custo novo.
- **A imagem é a do momento,** tirada da transmissão pelo `ffmpeg` que vem na imagem do Home Assistant.
- **Só o dono a vê, na página, em Dispositivos, com um toque.** O modelo não tem ferramenta para isto: não vê a imagem e uma página lida não pode mandar abrir uma câmara.
- **A imagem não se guarda** na VM, na conversa, na memória nem nas cópias, e não vai para nenhum serviço de IA.
- **Cada vez que se abre uma câmara fica no registo, e o travão impede-o** (`astro_home_camera`, nível 1).
- **A política de segurança da página não muda.** A imagem é desenhada numa tela, e a página continua sem aceitar imagens de outros endereços.
- **O ASTRO diz se a câmara responde e se está a gravar,** segundo ela própria. Não a liga, desliga nem roda.

## Alternativas

- **Mostrar a imagem na conversa:** passava pela IA, que está fora da VM.
- **Vídeo em direto:** ocupava a VM o tempo todo (2 CPUs) e pedia mais portas e programas na página.
- **Câmaras de outras marcas pela rede de casa (ONVIF, RTSP):** a VM não vê a rede de casa, e era preciso que o PC fizesse a ponte e guardasse as senhas delas.
- **Câmaras da Xiaomi:** o [go2rtc](https://github.com/AlexxIT/go2rtc/blob/master/internal/xiaomi/README.md), que vem com o Home Assistant, lê muitos modelos de graça, mas tem de estar na mesma rede da câmara. Também precisava da ponte pelo PC, que não foi testada, e ficava com acesso à conta Xiaomi inteira. Fica para quando se souber o modelo da câmara do dono.

## Limitações

- **Não mostra gravações antigas.** Ficam no cartão da câmara ou na conta da marca, que o Home Assistant não lê.
- **A imagem vem pela nuvem da Tuya,** como na aplicação Smart Life, e passa pela VM. Demora alguns segundos.
- **Câmaras de outras marcas não aparecem,** nem as das Alexas com ecrã.
- **Os testes usam o Home Assistant e o OpenClaw reais, com um Smart Life falso e uma imagem fixa.** Uma câmara verdadeira confirma-se na VM.
