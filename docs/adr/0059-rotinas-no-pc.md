# 59. Rotinas que juntam o PC e a casa

**Estado:** aceite (2026-12-30)

## Contexto

O dono quer dizer "modo trabalho" e ter o PC pronto, como no Kobi. O ASTRO já abria aplicações, arrumava janelas e mudava o volume, uma ação de cada vez e sempre através do modelo. As rotinas só mexiam na casa.

## Decisão

- **As rotinas são as mesmas da casa** ([decisão 22](0022-casa.md)), com um passo novo, `pc`. "Modo trabalho" pode acender a luz, abrir o Word à esquerda e baixar o som. Diz-se o nome e corre sem passar pelo modelo, ou corre à hora marcada.
- **Só entra o que já se faz sem autorização:** abrir, fechar, janelas, volume, música e bloquear. Ficheiros, tarefas, suspender e desligar ficam de fora, porque uma autorização dada uma vez não serve para eles.
- **Autoriza-se ao guardar, com os passos em palavras.** Um passo que a página não reconheça mostra-se tal como veio.
- **O PC confirma os nomes ao guardar**, por isso tem de estar ligado. A lista autorizada continua no PC, e é ele que recusa o resto quando a rotina corre.
- **Espera pela janela.** Uma aplicação que a rotina abriu tem até 20 segundos para aparecer antes de se arrumar.
- **Um lado não para o outro.** Com o PC desligado faz-se o que é da casa, e com a casa sem responder faz-se o que é do PC. O ASTRO diz o que ficou por fazer.
- **"Desfaz isso" repõe o volume e as janelas**, e diz que aplicações ficaram abertas.

O agente do Windows não muda: a rotina usa as ações que ele já tem.

## Limitações

- As rotinas vivem no plugin da casa: sem o Home Assistant instalado, não há rotinas.
- Uma aplicação que mostra primeiro um ecrã de abertura pode ficar com esse arrumado, e não com a janela final.
- O volume de uma aplicação só muda se ela já estiver a tocar.
- Abrir um site abre um separador. Não se arruma pelo nome do site, só pelo do navegador.
- Testado com um PC simulado. Falta experimentar num Windows verdadeiro.
