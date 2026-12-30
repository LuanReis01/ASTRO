# 6. Instalação reproduzível, sem Docker e sem acesso ao GitHub

**Estado:** aceite (2026-12-27)

## Decisão

- Um só ficheiro, criado a partir do repositório, instala tudo. A VM não guarda credenciais do GitHub.
- O contentor do Home Assistant é a exceção, e só se instala a pedido ([ADR 22](0022-casa.md)).
- Node.js e OpenClaw têm versão exata e soma de verificação. Correr o instalador outra vez é seguro.
- O Gateway é um serviço do sistema, com utilizador próprio, sem privilégios e com a configuração só de leitura. O serviço de metadados da OCI fica-lhe vedado.
- **O serviço só arranca se o plugin de autorização decidir uma chamada de teste.** Sem plugin, não há ASTRO.
- O travão é um ficheiro do `root` numa pasta em que o serviço escreve, mas não apaga o que não é seu.
- O Tailscale Serve é configurado pelo `root`, não pelo OpenClaw. Assim, o serviço não tem poder sobre a rede e arranca mesmo com o Tailscale em baixo.
- As cópias são cifradas com uma chave pública. A chave que as abre não fica na VM.
- **Para mudar de VM há um só comando, `astro copia mudar` (2026-12-30).** Para o ASTRO e a casa antes da última cópia, e assim ficam mesmo que a VM reinicie. O travão sozinho deixava o Home Assistant a renovar o acesso ao Smart Life e à Amazon, e duas VMs com as mesmas contas podiam invalidar-se.

## O caminho /tools

O OpenClaw aceita chamadas diretas a ferramentas por HTTP só com o token, sem dispositivo emparelhado. Isso contraria a [decisão 3](0003-acesso-so-pela-rede-privada.md). O caminho `/tools` é por isso bloqueado no Tailscale Serve e só funciona dentro da VM. O comando `astro rede` confirma o bloqueio e, se falhar, não publica o ASTRO.

## Consequências

- As cópias ficam na VM até alguém as copiar para fora. Enviá-las para o Object Storage da OCI precisa de uma credencial própria e fica para depois.
- A monitorização vive na VM e não avisa se a VM inteira parar.
- Abrir ferramentas de nível 2 já é possível do lado do arranque, mas continua a ser uma alteração à parte.
