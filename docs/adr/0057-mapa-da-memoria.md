# 57. As memórias ligadas por assunto, em mapa e no Obsidian

**Estado:** aceite (2026-12-30)

## Contexto

O dono viu o Kobi, que tem um mapa de memórias, e pediu o mesmo, com o Obsidian. A cópia no PC (ADR 54) juntava quase tudo em três ficheiros, por isso o gráfico do Obsidian ficava quase vazio. A página só tinha uma lista.

## Decisão

**Um assunto é uma palavra que pelo menos duas memórias têm em comum**, sem contar acentos, plurais nem palavras de todos os dias. "Vai a Lyon na Páscoa" e "A irmã vive em Lyon" ficam ligadas por Lyon. Se a palavra está em quase todas as memórias, não liga nada.

- Calcula-se ao ler, sem modelo e sem tabela nova. O que se esquece desaparece também dos assuntos.
- **Na página**, em **Memória**, há **Lista** e **Mapa**. Escolher um ponto acende os que lhe estão ligados e mostra essas memórias, com **Corrigir** e **Esquecer**. O mesmo está em botões, para quem não vê o desenho.
- **No PC**, cada memória é uma nota em `Memórias` e cada assunto uma nota em `Assuntos`, com ligações nos dois sentidos. O gráfico do Obsidian desenha-as sozinho. As regras do ADR 54 mantêm-se: só num sentido, desligada de origem, e apaga-se ao desligar.

## Alternativas recusadas

- **Ligar pelos vetores da memória.** Experimentado: as semelhanças entre memórias curtas ficaram quase todas entre 0,84 e 0,95, e a caldeira aparecia ligada ao seguro do carro.
- **Pedir os assuntos ao modelo.** Gastava a quota gratuita e dava ligações diferentes de cada vez.
- **Uma biblioteca de gráficos.** O desenho são cerca de cem linhas, e a página não ganha dependências.

## Limitações

- Não junta sinónimos: "carro" e "Clio" só se ligam se uma memória disser os dois.
- O mapa mostra as 200 memórias mais recentes. No PC há até 1000 notas; as mais antigas ficam só na lista.
- O agente do Windows tem de ser atualizado para aceitar as duas pastas novas.
- O gráfico foi verificado pelas ligações escritas nos ficheiros, não dentro do Obsidian.
