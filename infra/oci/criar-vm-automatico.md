# Criar a VM automaticamente quando houver vaga

Para usar quando a consola da Oracle responde "Out of capacity". O script tenta criar a VM `astro` de 3 em 3 minutos, alternando entre AD-1, AD-2 e AD-3, e para assim que ela existir.

**Antes de começar**, já devem existir:

- a chave SSH do [passo 1 do guia da VM](criar-vm.md);
- a rede `astro-vcn` do passo 2 do mesmo guia.

Tudo é feito no **PC Windows**. O PC tem de ficar ligado, com Internet e com a janela aberta. O script impede a suspensão automática, mas fechar a tampa de um portátil suspende-o na mesma.

## 1. Instalar o programa da Oracle

1. Descarregar o [instalador oficial do OCI CLI](https://github.com/oracle/oci-cli/releases/download/v3.99.1/oci-cli-3.99.1-Windows-Server-Installer.msi) (cerca de 40 MB). O nome diz "Windows-Server", mas é o instalador que a Oracle indica para Windows.
2. Abrir o ficheiro descarregado e carregar em **Next** até **Finish**, sem mudar nada.
3. Quando o Windows pedir autorização, confirmar que o fornecedor é **Oracle America, Inc.** e aceitar. Se for outro, cancelar.
4. **Fechar todas as janelas do PowerShell** e abrir uma nova: menu Iniciar, escrever `PowerShell`, Enter.
5. Escrever este comando e carregar em Enter:

```powershell
oci --version
```

**Deve aparecer:** `3.99.1`.

**Se aparecer "não é reconhecido" ou "not recognized":** a janela é antiga. Fechar e abrir outra. Se continuar, reiniciar o PC.

## 2. Ligar o programa à conta

Na mesma janela:

```powershell
oci --region eu-frankfurt-1 setup bootstrap --profile-name ASTRO
```

1. O browser abre a página de entrada da Oracle. Se pedir **Cloud Account Name**, é o nome que aparece na consola antes de `(root)`. Entrar como habitualmente.
2. Se o Windows perguntar pela firewall, carregar em **Cancelar**. A ligação funciona na mesma.
3. Quando o browser mostrar **"Authorization completed!"**, voltar ao PowerShell.
4. O PowerShell pede `Enter a passphrase for your private key`. Escrever `N/A`, em maiúsculas, e Enter. **Nada aparece no ecrã enquanto se escreve, é normal.**
5. Pede para repetir. Escrever `N/A` outra vez e Enter.

**Deve aparecer:** `Uploaded new API key with fingerprint:` e `Config written to:`.

Isto cria uma chave de acesso à conta da Oracle, guardada no PC em `.oci`, dentro da pasta do utilizador. Tem os mesmos poderes que a conta: não copiar nem enviar essa pasta a ninguém. O passo 5 remove a chave.

## 3. Guardar o script

Descarregar o ficheiro `criar-vm.ps1` para a pasta **Transferências** (*Downloads*). Não o abrir com duplo clique. Confirmar no PowerShell:

```powershell
Test-Path "$HOME\Downloads\criar-vm.ps1"
```

**Deve aparecer:** `True`. Se aparecer `False`, o ficheiro está noutra pasta ou tem outro nome, por exemplo `criar-vm (1).ps1`.

**Se não houver forma de descarregar o ficheiro:** abrir o script, copiar o texto todo e correr este comando, que o guarda com a codificação certa:

```powershell
[IO.File]::WriteAllText("$HOME\Downloads\criar-vm.ps1", (Get-Clipboard -Raw).TrimStart([char]0xFEFF), (New-Object Text.UTF8Encoding $true))
```

## 4. Pôr a correr

```powershell
powershell -ExecutionPolicy Bypass -File "$HOME\Downloads\criar-vm.ps1"
```

A autorização de execução vale só para este comando e não altera o Windows.

**Deve aparecer**, ao fim de alguns segundos:

```text
[23:10:02] A verificar a conta, a rede e a imagem...
[23:10:15] Tudo certo: eu-frankfurt-1, Canonical-Ubuntu-24.04-aarch64-..., 2 OCPU, 12 GB, 50 GB.
[23:10:15] Deixa esta janela aberta. Para parar, carrega em Ctrl+C.
[23:10:21] Tentativa 1, AD-1: sem vaga. Próxima tentativa às 23:13:38.
```

"Sem vaga" é normal. Pode demorar horas ou dias, e não há garantia de quando surge uma vaga. Se o PC reiniciar, basta repetir o comando deste passo.

| Mensagem | O que fazer |
| --- | --- |
| `sem vaga` | Nada, o script continua |
| `a Oracle pediu para abrandar` | Nada, o script espera 10 a 30 minutos |
| `falha passageira da rede ou da Oracle` | Nada, exceto se o PC estiver sem Internet |
| `PAROU:` | Ler a explicação. Se não chegar, enviar essa linha no projeto |
| `A VM 'astro' existe` | Seguir para o passo 5 |

As mensagens ficam também em `astro-criar-vm.log`, na pasta do utilizador. Esse ficheiro não contém chaves.

## 5. Quando a VM existir

1. Anotar o **IP público** que o script mostra.
2. Fazer os passos 4 e 5 do [guia da VM](criar-vm.md): limitar o SSH ao teu endereço e confirmar a máquina.
3. Remover a chave de acesso do passo 2, que já não é precisa. Na consola da Oracle, abrir o ícone do perfil no canto superior direito, **User settings**, **API keys** (pode estar em **Tokens and keys**) e apagar a chave criada no dia do passo 2.

## Como o script evita custos e uma segunda VM

- Os valores são fixos: `VM.Standard.A1.Flex`, 2 OCPU, 12 GB e disco de 50 GB. Não há opção para os aumentar.
- Só avança na região principal da conta, onde existem os recursos gratuitos.
- Antes de cada tentativa procura máquinas no compartimento principal. Se já houver uma VM `astro` ou qualquer A1, para. Se não conseguir ver a lista, não cria nada.
- Só corre uma janela de cada vez.
- Perante limites da conta ou erros que não se resolvem a repetir, para e explica.

## Intervalo entre tentativas

A Oracle não publica um limite de pedidos por minuto. Recomenda esperar cada vez mais quando responde "demasiados pedidos", até 60 segundos ([documentação da API](https://docs.oracle.com/iaas/Content/API/Concepts/usingapi.htm)). O script é mais lento do que isso: 3 minutos entre tentativas e, se a Oracle pedir para abrandar, 10, 20 e depois 30 minutos.
