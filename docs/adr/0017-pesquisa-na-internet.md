# 17. Pesquisa na Internet gratuita e sem conta

**Estado:** aceite (2026-12-27)

## Contexto

A pesquisa estava desligada até se escolher um fornecedor. O dono não quer pagar mais serviços, e a pesquisa tem de passar pelos plugins, para a memória saber que a conversa leu conteúdo externo.

## Decisão

- **Usar a pesquisa gratuita da Parallel** (`parallel-free`), pelo plugin oficial do OpenClaw. Não pede conta, chave nem cartão, e a empresa oferece-a para agentes pessoais.
- **O fornecedor fica escrito na configuração.** Sem ele, os modelos da OpenAI usam a sua própria pesquisa, que não passa pelos plugins.
- **O plugin instala-se com o OpenClaw**, na mesma versão e com soma de verificação.
- **Um pedido simples pesquisa-se logo (2026-12-28).** "Pesquise X" ou "quanto custa X" procura-se com as palavras da pessoa enquanto a resposta se prepara, em até 2,5 segundos, e poupa uma volta ao modelo. Não se faz se a mensagem fala de coisas pessoais, tem um número comprido ou pede algo a fundo: aí decide o modelo. Dos resultados vão os 5 primeiros, com 700 letras cada.
- **Preços, lojas e horários procuram-se no país da pessoa (2026-12-29).** O ASTRO fala português do Brasil e trazia preços em reais. O país vem do fuso horário configurado e junta-se à pesquisa, também às que o modelo escreve, se o pedido não disser outro lugar.
- **Só pesquisa.** Abrir páginas escolhidas pelo modelo continua fechado (ADR 4).
- **Depois de uma pesquisa, a conversa fica exposta:** guardar algo em nome do dono pede aprovação (ADR 7).

## Alternativas

- **DuckDuckGo:** também sem conta, mas a integração lê as páginas do site, sem API oficial, e costuma ser bloqueada em servidores.
- **Brave, Tavily, Exa:** exigem conta e chave. Ficam como reserva se a Parallel falhar muito.
- **SearXNG na VM:** mais um serviço para manter, e os motores que consulta bloqueiam muitas vezes endereços de servidores.

## Limitações

- **O texto da pesquisa vai para a Parallel, nos Estados Unidos.** A política de privacidade não indica por quanto tempo o guarda e permite usá-lo para melhorar o serviço. As instruções do ASTRO pedem para não incluir dados pessoais, mas isso é uma instrução ao modelo e não uma barreira.
- **O limite gratuito não está publicado.** Quando é atingido, o ASTRO diz que a pesquisa falhou.
- **Os testes usam um serviço falso** com o plugin e o OpenClaw reais. O serviço verdadeiro confirma-se na VM.
