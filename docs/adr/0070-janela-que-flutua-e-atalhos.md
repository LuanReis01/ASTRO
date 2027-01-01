# 70. A janela do ASTRO a flutuar, os atalhos e as pastas

**Estado:** aceite (2027-01-01)

## Contexto

A ilha ([ADR 64](0064-ilha-no-topo-do-ecra.md)) mostra a conversa falada, mas não se lhe pode escrever nem responder. Para isso era preciso ir buscar a janela do ASTRO e tapar o que se estava a fazer. O dono pediu uma janela flutuante, um modo compacto, atalhos de teclado e criar pastas.

## Decisão

- **A janela que flutua é a do ASTRO que já existe,** a que abre com o Windows. O agente encolhe-a, põe-na por cima das outras e, no fim, guarda-a na barra de tarefas com o tamanho que tinha. É a mesma conversa, com o microfone já autorizado, e não há segunda entrada na conta.
- **Dois tamanhos:** `talk`, com a conversa e onde escrever, e `compact`, só com o eclipse, o estado e a última frase. A página muda sozinha para o desenho pequeno quando a janela é muito baixa. Um pedido por autorizar vê-se nos dois.
- **Arrasta-se pela barra de cima, e cada tamanho volta onde ficou,** se esse monitor ainda existir.
- **Não tira o foco** quando é pedida por voz ou por escrito, nem ao ficar compacta. Só a tecla da conversa leva o foco para ela, porque é para escrever.
- **Com ela à vista, a ilha esconde-se.** Diziam o mesmo duas vezes.
- **Atalhos registados no Windows (`RegisterHotKey`):** `Ctrl+Alt+A` mostra e guarda, `Ctrl+Alt+C` troca de tamanho, `Ctrl+Alt+F` é para falar sem dizer o nome e `Ctrl+Alt+P` cala-o. O Windows só entrega ao agente essas combinações: ele nunca vê o que se escreve. Mudam-se em `autorizado.json`; uma tecla sozinha, sem ser F1 a F24, não é aceite.
- **Falar e parar passam pela VM,** pela ligação e com a chave que o agente já tem. O pedido só leva uma de duas palavras, `talk` ou `stop`, e chega às páginas do dono nos computadores, não ao iPhone.
- **Criar uma pasta é de nível 2,** como criar um ficheiro. "Desfaz isso" tira-a, só se ainda estiver vazia. O modelo não consegue pedir essa remoção.

## Alternativas

- **Juntar a conversa à ilha:** era desenhar outra vez, em WPF, o que a página já faz, e dar-lhe uma entrada própria na conta.
- **Uma aplicação própria (Electron, Tauri):** mais uma instalação, mais memória e outra autorização do microfone.
- **Janela flutuante do navegador (Picture-in-Picture):** exige um clique de cada vez e perde-se ao recarregar a página.
- **Ler o teclado todo (`SetWindowsHookEx`):** permitia qualquer combinação, mas via tudo o que se escreve.
- **`Ctrl+Alt+Espaço`:** já é do Claude no Windows.

## Limitações

- O navegador tem um tamanho mínimo de janela, por isso a compacta pode ficar maior do que se pediu.
- Um atalho que outro programa já use fica sem efeito, e o registo di-lo.
- No teclado brasileiro, `Ctrl+Alt+C` é também `AltGr+C` (₢).
- Com o ASTRO aberto em dois computadores, falar e parar chegam aos dois.
- As outras aplicações "sempre por cima" podem tapá-la. Num jogo em ecrã completo exclusivo não aparece.
- A janela só se testa no Windows (`tests/windows/astro-pc.test.ts`).
