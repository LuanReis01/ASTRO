# 18. Entrar sem código nos aparelhos do dono

**Estado:** aceite (2026-12-27). Muda a ligação por código da [decisão 9](0009-interface-web.md).

## Contexto

Cada navegador novo mostrava um código, que se aprovava na VM. O dono não o quer fazer, nem no PC nem no telemóvel. Os aparelhos já provam quem são ao entrar na rede privada, com a conta Tailscale.

## Decisão

- **A conta Tailscale dona da VM entra sem código.** A página pede um código ao OpenClaw, como antes, e o plugin `astro-web` aprova-o em `/astro/entrar`.
- **Quem decide é o Tailscale desta máquina.** O plugin pergunta-lhe, pelo socket local, de que conta é o aparelho e de que conta é a VM. Só aceita se forem a mesma.
- **O código tem de ter sido pedido pelo mesmo aparelho.** Um aparelho do dono não aprova o código de outro.
- **Tudo o resto continua a pedir código:** outra conta, aparelhos com etiqueta (não são de ninguém), pedidos de outro sítio, da Internet pública (Funnel) ou sem Tailscale.
- **Cada navegador continua a ter a sua chave** e aparece em `sudo astro dispositivos`.

## Alternativas

- **Entrada pelo Tailscale do próprio OpenClaw** (`allowTailscale`): obriga a deixar o OpenClaw gerir o Tailscale, que aqui é ligado por `sudo astro rede`.
- **Chave de uso único do OpenClaw** (a do código QR): regista o navegador, mas a chave que este recebe deixa de servir quando se recarrega a página.

## Limitações

- **Quem usar um aparelho ligado à conta Tailscale do dono fala com o ASTRO como se fosse ele.** O bloqueio do ecrã passa a contar mais.
- **Um aparelho perdido retira-se primeiro no Tailscale.** Retirado só no ASTRO, volta a entrar sozinho.
- **Um programa dentro da VM pode fingir ser o Tailscale Serve.** O Gateway só escuta na própria máquina, e quem já lá corre programas está dentro da mesma fronteira de confiança.
- **A resposta do Tailscale é simulada nos testes.** O verdadeiro confirma-se na VM.
