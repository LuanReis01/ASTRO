# 3. Acesso só pela rede privada

**Estado:** aceite (2026-12-26)

## Decisão

- O Gateway escuta só em loopback e será publicado na rede Tailscale com Tailscale Serve.
- Nenhuma porta TCP fica aberta à Internet. O Tailscale Funnel não é usado.
- O acesso exige três coisas: pertencer à rede Tailscale, ter o token e ter o dispositivo emparelhado. O caminho `/tools`, que dispensa o emparelhamento, não é publicado (decisão [6](0006-instalacao-na-vm.md)).

## Consequências

- Serviços que precisem de um endereço público, como a Alexa, ficam fora até haver uma decisão própria.
- Um erro na configuração do Tailscale pode cortar o acesso. O SSH público só fecha depois de o acesso privado estar confirmado.
