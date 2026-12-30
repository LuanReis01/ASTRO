# Arquitetura do ASTRO

Uma vista de conjunto. O porquê de cada escolha está em [docs/adr](adr), e o dia a dia em [operar](guias/operar.md).

```mermaid
flowchart LR
  subgraph casa[Aparelhos do dono]
    pagina[Página no PC e no iPhone]
    agente[Agente do Windows]
  end
  subgraph vm[VM na Oracle]
    gateway[OpenClaw com os plugins do ASTRO]
    voz[Voz: ouvir e falar]
    base[(PostgreSQL com pgvector)]
    ha[Home Assistant]
    oficina[Oficina, sem rede]
  end
  subgraph fora[Serviços externos]
    ia[Modelos de IA]
    google[Google Calendar e Gmail]
    tuya[Smart Life e Alexa]
    net[Pesquisa, notícias e tempo]
  end
  pagina <-->|Tailscale| gateway
  agente -->|Tailscale| gateway
  gateway --> voz
  gateway --> base
  gateway --> ha
  gateway --> oficina
  gateway --> ia
  gateway --> google
  gateway --> net
  ha --> tuya
```

## O caminho de um pedido

1. A página reconhece a palavra "ASTRO" no próprio aparelho e envia a fala para a VM, que a passa a texto ([voz](adr/0008-voz-na-vm.md)).
2. Horas, tempo, agenda do dia, estado e diário respondem-se por código, sem nenhum modelo.
3. O resto vai para um modelo gratuito ou para o Claude Pro, conforme o pedido ([modelos](adr/0010-modelos-de-ia.md)), com a memória que vem ao caso ([memória](adr/0007-memoria-no-openclaw.md)).
4. Cada ferramenta que o modelo chama passa pela política: corre, pede autorização, pede o PIN ou é recusada ([níveis](adr/0004-niveis-de-autorizacao.md), [PIN](adr/0028-autorizacao-reforcada.md)). Ler conteúdo de outras pessoas marca a conversa, e a partir daí pergunta-se mais.
5. A resposta volta em texto e em voz.

## Onde está cada coisa

| O quê | Onde |
| --- | --- |
| Código de cada parte | A tabela do [README](../README.md) |
| Memória, agenda, projetos, diário | PostgreSQL, esquema `memory` (`packages/memory/migrations`) |
| Conversas | Pasta de dados do OpenClaw, na VM |
| Documentos enviados e feitos | Pasta de dados do plugin de documentos, na VM |
| Contas e chaves | `/etc/astro`, só para o serviço. A chave que abre as cópias de segurança não está na VM |
| O que o ASTRO pode fazer no PC | `autorizado.json`, no próprio PC |

Os dados que saem da VM estão em [Que dados vão para que serviço](dados.md).
