# Deixar o ASTRO agir no PC

Depois disto podes dizer "abre o Discord", "procura a fatura da luz", "põe o volume a 30", "minimiza o Spotify", "põe o Chrome no segundo monitor", "baixa só o som do Discord", "bloqueia o PC", "que música é esta?", "traduz o que copiei", "lê o PDF da luz que está nas Transferências", "guarda essa carta em Documentos", "cria uma pasta Férias em Documentos", "fica por cima" ou "porque é que o PC está lento?". Se não era isso, diz "desfaz isso". O ASTRO avisa sozinho quando o disco ou a memória estão quase cheios; para parar, diz "não me avises do PC". Criar pastas, criar, guardar e mover ficheiros, correr tarefas, suspender e desligar pedem sempre a tua autorização. O ASTRO não clica, não escreve nas aplicações e não corre comandos.

## Instalar

O PC tem de estar ligado ao Tailscale com a tua conta. No PowerShell, sem administrador, dentro da pasta do projeto:

```powershell
powershell -ExecutionPolicy Bypass -File infra\windows\pc\astro-pc.ps1 -Instalar -Endereco https://astro.EXEMPLO.ts.net/astro/
```

O endereço é o da página do ASTRO. A partir daí, o agente abre sozinho com o Windows, sem janela.

## O que está autorizado

Está em `%LOCALAPPDATA%\ASTRO\pc\autorizado.json`: as tuas pastas pessoais, as aplicações habituais que tens instaladas e alguns sites.

- **Aplicações:** menu Iniciar, **ASTRO - Autorizar aplicações**. Escolhe as que queres mudar (Ctrl para várias) e carrega em OK.
- **Tarefas:** cada ficheiro `.ps1` na pasta `tarefas`, ao lado, é uma tarefa. O ASTRO corre-a pelo nome do ficheiro. Já vem "Arrumar Transferências".

O que o ASTRO fez fica em `registo.txt`, na mesma pasta.

## A rede de casa

O ASTRO diz que aparelhos estão no Wi-Fi e no cabo ("quem está no Wi-Fi?"), dá-lhes os nomes que disseres ("o número 4 é o aspirador") e avisa quando aparece um novo. Só com o PC ligado, e só na rede em que o PC estava quando instalaste isto.

Se mudares de router, ou se instalaste fora de casa: já em casa, menu Iniciar, **ASTRO - Esta é a rede de casa**. Para parar os avisos, diz "não me avises de aparelhos novos".

## A ilha no topo do ecrã

Quando falas com o ASTRO e a janela dele não está à frente, aparece em cima, ao centro, o que ele ouviu e o que responde. Os cliques passam através dela. Para a tirar, diz "esconde a ilha"; para voltar, "mostra a ilha". Para a veres sem falar:

```powershell
powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\ASTRO\pc\astro-pc.ps1" -VerIlha
```

## A janela por cima das outras, e os atalhos

| Teclas | O que fazem |
| --- | --- |
| `Ctrl+Alt+A` | Mostra a janela do ASTRO por cima das outras, ou guarda-a |
| `Ctrl+Alt+C` | Troca entre a conversa e o tamanho pequeno |
| `Ctrl+Alt+F` | Falar já, sem dizer "ASTRO" |
| `Ctrl+Alt+P` | Calar o ASTRO |

Também podes dizer "fica por cima", "fica pequeno" e "guarda a janela". Arrasta-a pela barra de cima: volta sempre onde a deixaste. Ao abri-la pela barra de tarefas, tem o tamanho normal.

Para mudar as teclas, junta isto a `autorizado.json`, só com as que queres mudar, e reinicia o PC. Um texto vazio desliga o atalho. Se outro programa já usar uma combinação, o `registo.txt` diz qual.

```json
"atalhos": { "janela": "Ctrl+Alt+J", "compacta": "", "falar": "Ctrl+Alt+F", "parar": "F8" }
```

## A cópia da memória

Na página, **Memória**, **Ligar a cópia no PC**. O ASTRO passa a manter a pasta `Memória do ASTRO`, na tua pasta de utilizador, com o que sabe em ficheiros de texto. É só para ler: o que lá mudares não chega ao ASTRO e perde-se na cópia seguinte. Os teus próprios ficheiros, na mesma pasta, ficam como estão. Desligar apaga a cópia.

## Retirar

```powershell
powershell -ExecutionPolicy Bypass -File infra\windows\pc\astro-pc.ps1 -Remover
```

## Se falhar

- **"O PC está desligado…":** o PC está apagado, suspenso ou sem Tailscale.
- **"não está na lista autorizada":** autoriza a aplicação no menu Iniciar, como acima.
- **"Ainda não sei qual é a rede de casa" ou "não está na rede de casa":** menu Iniciar, **ASTRO - Esta é a rede de casa**.
- **O registo diz que o ASTRO já não reconhece este PC:** instala outra vez.
