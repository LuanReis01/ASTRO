# 60. O que está a tocar e o que copiei

**Estado:** aceite (2026-12-31)

## Contexto

O dono quer no ASTRO as ferramentas do Kobi. Faltava perguntar "que música é esta?" e pedir "traduz o que copiei". O ASTRO já parava e passava a música, mas não sabia o que tocava.

## Decisão

- **Duas ações novas em `astro_pc`:** `playing` e `clipboard`. Só leem, por isso não pedem autorização.
- **A música vem do próprio Windows**, das sessões que ele mostra ao lado do volume. Funciona com o Spotify, o navegador e outros, sem contas nem chaves.
- **O que foi copiado só se lê quando a pessoa pede.** Não há vigia, não fica no registo do PC e são no máximo 20 000 caracteres.
- **O que um programa marcou como secreto não sai do PC.** Os gestores de senhas usam as marcas do Windows `ExcludeClipboardContentFromMonitorProcessing`, `Clipboard Viewer Ignore` ou `CanIncludeInClipboardHistory` a zero.
- **Contam como conteúdo de fora.** Um título ou um texto copiado pode trazer ordens escritas por outra pessoa.

## Alternativas

- **API do Spotify:** exige uma conta de programador, e controlar a música exige Premium. Fica por decidir se o dono quiser pedir músicas pelo nome.
- **Ouvir a música pelo microfone:** os serviços que a reconhecem são pagos ou têm limites curtos.
- **Escrever no que está copiado:** apagava o que a pessoa lá tinha.

## Limitações

- Uma senha copiada à mão, de um programa que não a marca, é lida se a pessoa pedir "lê o que copiei".
- Aplicações que não se anunciam ao Windows não aparecem.
- O agente do Windows tem de ser atualizado. Até lá, o ASTRO diz que ele não conhece essa ação.
