# Deixar o ASTRO ver o ecrã do PC

Depois disto podes dizer "olha para o meu ecrã" e perguntar sobre o que lá está. O ASTRO só vê: não clica, não escreve, e só olha quando pedes.

A imagem vai para a IA que estiver a responder (OpenAI, Cloudflare ou Anthropic). Fecha o que não queres que ela veja.

## Instalar

1. **No PC**, abre a [página oficial do OpenClaw Companion](https://github.com/openclaw/openclaw-windows-node/releases/latest) e descarrega `OpenClawCompanion-Setup-x64.exe`. Instala-o. É gratuito e não pede administrador.
2. No assistente, escolhe **Connect to an existing Gateway**. Não escolhas as opções que instalam um Gateway no PC.
3. **Na VM**, corre `sudo astro ecra` e cola no programa o código que aparece.
4. **Na VM**, corre `sudo astro dispositivos`, copia o ID do pedido do PC e corre `sudo astro aprovar ID`.
5. **No PC**, abre as permissões do programa. Liga **Modo Node** e **Screen capture**, e desliga todas as outras: System tools, Browser control, Camera, Canvas e Location.
6. **Na VM**, corre `sudo astro ecra aprovar`.

Experimenta: "ASTRO, o que está no meu ecrã?"

## Se falhar

- **"Nenhum computador com a tela partilhada está ligado":** o PC está apagado ou suspenso, ou o OpenClaw Companion está fechado.
- **O ASTRO pede autorização:** a tua frase não falava do ecrã. Autoriza, ou diz "olha para o ecrã".

Para voltar atrás, desinstala o OpenClaw Companion e corre na VM `sudo astro dispositivos` e `sudo astro openclaw devices remove ID`.
