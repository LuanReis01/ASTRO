# 36. Saúde do PC

**Estado:** aceite (2026-12-28)

## Contexto

O dono quer perguntar "porque é que o PC está lento?" e ser avisado antes de o disco ou a memória encherem. A ideia vem do [Mark-LVIII](https://github.com/FatihMakes/Mark-LVIII), sem código dele, cuja licença não permite uso comercial.

## Decisão

- **Uma ação nova em `astro_pc`, `health`:** processador, memória, ocupação do disco, espaço livre, há quanto tempo o PC está ligado e os programas que mais gastam. Só lê, por isso não pede autorização.
- **Os números vêm dos contadores do Windows**, medidos durante 3 segundos. Veem todos os programas sem ser administrador e não dependem da língua do Windows.
- **De 5 em 5 minutos, com o PC ligado, veem-se só a memória e os discos.** Não gasta nenhum modelo e não fica no registo do PC.
- **Poucos avisos, e só entre as 8h e as 23h:**

| Aviso | Quando | Repete |
| --- | --- | --- |
| Disco quase cheio | Menos de 10 GB livres | Uma semana depois, ou depois de ter voltado a 15 GB |
| Memória quase cheia | 92 % ou mais em três leituras seguidas | 6 horas depois |

- **Desligam-se a pedido:** "não me avises do PC".

## Alternativas

- **Avisar do processador:** um jogo ou um vídeo a converter usam-no todo, e isso não é um problema.
- **Temperaturas:** o Windows não as dá sem administrador ou sem instalar outro programa.
- **Fechar programas sozinho:** o ASTRO diz o que gasta, e a pessoa decide.

## Limitações

- Diz o que gasta naquele momento. Uma lentidão que já passou não se vê.
- Discos com menos de 32 GB e discos externos amovíveis não contam.
