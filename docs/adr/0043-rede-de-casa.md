# 43. Os aparelhos da rede de casa

**Estado:** aceite (2026-12-29)

## Contexto

O dono quer saber que aparelhos estão na sua rede, ser avisado de um novo, e que o ASTRO fale com o router só por interfaces suportadas. A VM está na cloud e não vê a rede de casa. O único ponto do ASTRO lá dentro é o [agente do PC](0027-agir-no-pc.md).

## Decisão

- **É o PC que olha, de 10 em 10 minutos e a pedido.** Pergunta a cada endereço da rede quem está lá (ARP, o que qualquer computador já faz para falar com outro), pede os nomes ao router e lê a apresentação que cada aparelho publica por UPnP. Não experimenta portas, senhas nem falhas, e não precisa de administrador.
- **Só a rede de casa.** Reconhece-se pelo endereço físico do router, guardado no PC ao instalar. Noutra rede, o PC não pergunta nada a ninguém. Muda-se no menu Iniciar, e nenhuma ação do ASTRO a muda.
- **O PC não fica preso.** Ver a rede demora cerca de 10 segundos e corre à parte. Entretanto o agente cumpre outras ordens.
- **Uma ferramenta, `astro_network`:** ver a lista, dar um nome a um aparelho e ligar ou desligar o aviso. É de nível 1.
- **O fabricante sai do endereço físico,** pela lista pública do IEEE, que vai com o plugin (`data/fabricantes.json`, tirada do pacote [oui-data](https://github.com/silverwind/oui-data) 2.1.90). Nada se pergunta na internet. Os endereços ficam na VM e não vão para o modelo.
- **O aviso de aparelho novo:**

| Quando | O que faz |
| --- | --- |
| Primeiras 24 horas | Aprende quem é de casa, sem avisar |
| Entre as 8h e as 23h | Avisa uma vez, com o fabricante e o que o aparelho diz ser |
| De noite | Espera pelas 8h |

- **O nome que um aparelho dá a si próprio é conteúdo externo.** Fica só com letras, números e pouco mais, em 40 caracteres, e a conversa fica marcada. Depois disso, calar os avisos pede autorização: um aparelho podia chamar-se o que fosse preciso para passar despercebido.
- **Ao router só se pergunta se a internet está ligada e desde quando,** pela interface normalizada (UPnP IGD), que não pede senha. O do dono, um Vodafone HG8247X6, oferece-a.

## Alternativas

- **Ler a lista na página do router:** exigia guardar a senha dele, e a página não é uma interface suportada.
- **Reiniciar a ligação ou abrir portas por UPnP:** a interface deixa, mas cortava a internet ou abria a casa para fora.
- **Uma ferramenta como o nmap:** outro programa no PC, para saber mais do que é preciso.
- **Um aparelho sempre ligado em casa** via a rede com o PC desligado, mas é uma compra.

## Limitações

- Com o PC desligado, a lista é a da última vez, e um aparelho novo só se descobre quando ele voltar.
- Um telemóvel com o ecrã apagado pode não responder. Pergunta-se duas vezes, mas às vezes falta. Por isso, não serve para saber quem está em casa.
- Os telemóveis escondem o fabricante e podem trocar de endereço. Nesse caso contam como um aparelho novo.
- Quem imitar o endereço de um aparelho conhecido não é detetado.
- Uma rede de convidados separada não se vê. Numa rede grande, só se veem os 254 endereços à volta do PC.
- Um aparelho sem nome que não volta em 90 dias é esquecido.
