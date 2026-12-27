#!/usr/bin/env bash
# Recusa ligações novas vindas de fora, exceto Tailscale e, enquanto for preciso, SSH.
# Usa uma tabela própria: não altera as regras que a Oracle e o Tailscale gerem.
set -euo pipefail

ssh_publico='tcp dport 22 accept'
if [[ -e /etc/astro/ssh-publico-fechado || -e /run/astro/ssh-fechado-provisorio ]]; then
  ssh_publico=''
fi

nft -f - <<REGRAS
table inet astro
delete table inet astro
table inet astro {
  chain entrada {
    type filter hook input priority filter - 10; policy drop;
    iifname { "lo", "tailscale0" } accept
    ct state established,related accept
    ct state invalid drop
    meta l4proto { icmp, ipv6-icmp } accept
    udp sport 67 udp dport 68 accept
    udp sport 547 udp dport 546 accept
    udp dport 41641 accept
    iifname "podman*" meta l4proto { tcp, udp } th dport 53 accept
    ${ssh_publico}
  }
}
REGRAS
