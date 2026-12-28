# Deixar o ASTRO agir no PC

Depois disto podes dizer "abre o Discord", "procura a fatura da luz", "põe o volume a 30", "minimiza o Spotify", "põe o Chrome no segundo monitor", "baixa só o som do Discord", "bloqueia o PC" ou "porque é que o PC está lento?". Se não era isso, diz "desfaz isso". O ASTRO avisa sozinho quando o disco ou a memória estão quase cheios; para parar, diz "não me avises do PC". Criar e mover ficheiros, correr tarefas, suspender e desligar pedem sempre a tua autorização. O ASTRO não clica, não escreve nas aplicações e não corre comandos.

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

## Retirar

```powershell
powershell -ExecutionPolicy Bypass -File infra\windows\pc\astro-pc.ps1 -Remover
```

## Se falhar

- **"O PC está desligado…":** o PC está apagado, suspenso ou sem Tailscale.
- **"não está na lista autorizada":** autoriza a aplicação no menu Iniciar, como acima.
- **O registo diz que o ASTRO já não reconhece este PC:** instala outra vez.
