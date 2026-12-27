# Usar e recuperar o ASTRO na VM

`sudo astro ajuda` mostra todos os comandos. Todos correm **na VM**.

| Situação | O que fazer |
| --- | --- |
| Quero ver se está tudo bem | `sudo astro estado` |
| O ASTRO fez algo que não devia | `sudo astro travar`. Fica parado, mesmo que a VM reinicie |
| Voltar a ligar | `sudo astro soltar` |
| O Gateway não arranca | `sudo astro registos` e mostrar as mensagens no projeto |
| Conversar com o ASTRO | Abrir `https://NOME-DA-VM/astro/` com o Tailscale ligado. `sudo astro estado` mostra o endereço completo |
| Ligar um navegador novo | Clicar em **Pedir código** na página e correr na VM o comando que aparece |
| Falar com o ASTRO sem botões | Carregar uma vez no microfone, no topo da página, e dizer "ASTRO" e o pedido. Para o PC abrir sozinho à escuta, ver [este guia](../../infra/windows/ouvir-sempre.md) |
| Falar com ele no iPhone | Com a página aberta e o ecrã aceso, funciona como no PC. Um atalho dos Atalhos Vocais pode abrir `https://NOME-DA-VM/astro/?ouvir`, que começa logo a ouvir o pedido. Só com o iPhone desbloqueado |
| Perdi um dispositivo | `sudo astro dispositivos` e `sudo astro openclaw devices remove ID` |
| Ligar a aplicação do OpenClaw no telemóvel | `sudo astro telemovel`, ler o código na aplicação e escolher o acesso **Full**. Depois, `sudo astro dispositivos` e `sudo astro aprovar ID` |
| Mudar a voz do ASTRO | `sudo astro voz faber`. A voz própria é a `astro`. As outras são `cadu`, `faber`, `jeff` e `dii` |
| Confirmar que uma cópia abre | `sudo astro copia testar /var/backups/astro/FICHEIRO` |
| Voltar aos dados de uma cópia | `sudo astro copia repor /var/backups/astro/FICHEIRO` |
| O Tailscale falhou e não consigo entrar | Consola da Oracle, na página da VM: **Console connection > Launch Cloud Shell connection**. Entrar com `ubuntu` e a palavra-passe do guia, e correr `sudo astro ssh abrir` |

## O que acontece sozinho

- **Queda:** o serviço volta em segundos e nunca desiste de tentar.
- **Bloqueio:** se o Gateway deixar de responder 3 minutos, é reiniciado.
- **Plugin de autorização em falta:** o serviço recusa arrancar.
- **Base de dados da memória em baixo:** o ASTRO continua a conversar, sem se lembrar de nada, e avisa.
- **Serviço de voz em baixo:** volta sozinho. Entretanto o ASTRO funciona por texto, e avisa.
- **IA gratuita esgotada:** responde a seguinte da lista e, no fim, o Claude Pro.
- **Claude Pro no limite:** o ASTRO avisa e não troca sozinho para um modelo mais fraco. Espera, ou escreve "usa o gratuito".
- **Correções de segurança do Ubuntu:** todos os dias. Se for preciso reiniciar, é às 04:30.
- **Cópia cifrada:** todos os dias às 03:30. Ficam as 14 mais recentes.
- **Avisos:** aparecem em `sudo astro estado` e quando entras por SSH. Para os receberes no telemóvel falta escolher um serviço e indicá-lo com `sudo astro alertas`.

A monitorização corre dentro da VM. Se a VM inteira parar, não chega nenhum aviso.

## Reconstruir numa VM nova

1. Criar a VM e seguir o [guia de instalação](instalar-na-vm.md) até ao passo 3.
2. Copiar do PC a cópia mais recente: `scp -i "$HOME\.ssh\astro_oci" "$HOME\ASTRO-copias\FICHEIRO" ubuntu@astro:`
3. Na VM: `sudo astro copia repor ~/FICHEIRO`, com a chave das cópias.

Voltam a memória, as conversas, os dispositivos, o token, as contas de IA e o registo de decisões. A conta Claude é a exceção: entra-se outra vez com `sudo astro modelo claude`. A rede privada liga-se de novo no passo 2 do guia.

## Atualizar

Correr o instalador novo por cima do antigo. Antes de trocar o OpenClaw, ele faz uma cópia de segurança. Se a versão nova falhar, correr o instalador anterior e repor essa cópia.

Para mudar a versão do OpenClaw no repositório, alterar juntos `package.json`, `packages/openclaw-plugin/package.json`, `packages/openclaw-memory/package.json`, `packages/openclaw-web/package.json`, `packages/openclaw-models/package.json` e `infra/host/runtime/`. Um teste confirma que coincidem. Correr também `pnpm test:integration:web`, porque a ligação por código usa uma parte do OpenClaw que não está documentada.
