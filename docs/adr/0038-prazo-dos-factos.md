# 38. Factos com prazo de validade

**Estado:** aceite (2026-12-28)

## Contexto

É a melhoria 2 que o ASTRO propôs e o dono aprovou, a partir do MemHouse. A memória já guardava de onde veio cada facto e quando. Faltava saber até quando vale: "estou no Porto até sexta" continuava a parecer verdade um mês depois.

## Decisão

- **Uma coluna, `valid_until`:** o último dia em que o facto vale. Quase todos ficam sem ela.
- **Nunca apaga nem esconde.** Depois do prazo, o facto continua a ser encontrado e chega ao modelo com `expired_on`, para falar dele no passado. Se o prazo estiver errado, nada se perde.
- **Só um fim conhecido.** O modelo preenche-o quando a pessoa disse até quando. A revisão da conversa recebe a data e o dia da semana, para "até sexta" dar o dia certo, e um valor que não seja um dia do calendário é ignorado.
- **Repetir um facto cujo prazo passou tira-lhe o prazo:** voltou a valer. Uma dedução não mexe no prazo do que a pessoa disse.
- **Corrigir o texto mantém o prazo.** Um valor vazio tira-o.
- **O MemHouse não é instalado.** Só se aproveitou a ideia.

## Limitações

- Os factos já guardados ficam sem prazo.
- O prazo muda à meia-noite da VM, que está em UTC.
- Um modelo pode enganar-se nas contas de "daqui a três semanas". Por isso o facto só fica marcado.
