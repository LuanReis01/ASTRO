# Instalar o ASTRO na VM (tarefas 1.3 e 1.4)

Para fazer depois de a VM existir. Demora cerca de 40 minutos, quase tudo à espera.

Cada bloco diz onde se escreve: **no PC**, no Windows Terminal (PowerShell), ou **na VM**, na mesma janela depois de entrares por SSH. SSH é a forma de escrever comandos noutra máquina.

Se alguma coisa falhar, para e mostra a mensagem no projeto. Repetir a instalação não estraga nada.

## Antes de começar

1. Ter a VM criada e o SSH limitado ao teu endereço ([passos 4 e 5 do guia da VM](../../infra/oci/criar-vm.md)).
2. Criar uma conta gratuita em [tailscale.com](https://tailscale.com), no plano Personal. É a rede privada entre os teus dispositivos e o ASTRO.
3. Instalar o Tailscale no PC e no iPhone e entrar com essa conta nos dois.
4. Ter aberto o teu gestor de palavras-passe.
5. Ter o ficheiro `astro-instalador.tar.gz` na pasta Transferências do PC.

## 1. Copiar e instalar

**No PC**, troca `IP_DA_VM` pelo endereço público da VM:

```powershell
scp -i "$HOME\.ssh\astro_oci" "$HOME\Downloads\astro-instalador.tar.gz" ubuntu@IP_DA_VM:
ssh -i "$HOME\.ssh\astro_oci" ubuntu@IP_DA_VM
```

**Na VM**:

```bash
tar xzf astro-instalador.tar.gz
sudo ./astro/infra/host/instalar.sh
```

Na primeira vez descarrega cerca de 1,8 GB de modelos, para a memória e para a voz do ASTRO. Se a ligação falhar a meio, corre o mesmo comando outra vez: continua de onde parou.

No fim deve aparecer `Gateway: a funcionar, com o plugin de autorização confirmado`, `Memória: 0 factos guardados` e `Voz: astro`.

## 2. Ligar a rede privada

**Na VM**:

```bash
sudo astro rede
```

1. Aparece um endereço `https://login.tailscale.com/...`. Abre-o no PC e aceita a máquina.
2. Se aparecer outro endereço a pedir para ativar o **HTTPS** ou o **Serve**, abre-o e aceita. Não ligues o **Funnel**, que publica na Internet.
3. No fim aparece o endereço do ASTRO, parecido com `https://astro.exemplo.ts.net/astro/`. Guarda-o: é a página onde vais conversar com ele.
4. Na [lista de máquinas do Tailscale](https://login.tailscale.com/admin/machines), abre o menu **...** da máquina `astro` e escolhe **Disable key expiry**. Sem isto, a VM sai da rede ao fim de alguns meses.

## 3. Fechar a porta SSH pública

Só depois de entrares pela rede privada. A ordem protege-te de ficares de fora.

1. **Na VM**, define uma palavra-passe para o utilizador `ubuntu` com `sudo passwd ubuntu` e guarda-a. Não serve para SSH: só para a consola de emergência da Oracle.
2. **No PC**, abre uma segunda janela e entra pela rede privada:

   ```powershell
   ssh -i "$HOME\.ssh\astro_oci" ubuntu@astro
   ```

3. Nessa janela: `sudo astro ssh fechar`. A porta fecha à experiência, durante 10 minutos.
4. Abre uma terceira janela, entra da mesma forma e corre `sudo astro ssh confirmar`. Se não conseguires entrar, espera: a porta volta a abrir sozinha.
5. Na consola da Oracle, em **Networking > Virtual Cloud Networks > astro-vcn > Default Security List**, apaga a regra de entrada TCP 22. Não apagues as regras ICMP.

A partir daqui entras sempre com `ubuntu@astro`.

## 4. Ativar as cópias de segurança

**Na VM**:

```bash
sudo astro copia chave
sudo astro copia criar
sudo astro copia listar
```

O primeiro comando mostra uma chave **uma única vez**. Guarda-a no gestor de palavras-passe. Sem ela, ninguém abre as cópias, nem tu.

As cópias diárias ficam na própria VM. Se a VM desaparecer, desaparecem com ela. Uma vez por semana, copia-as para o **PC**:

```powershell
New-Item -ItemType Directory -Force "$HOME\ASTRO-copias" | Out-Null
scp -i "$HOME\.ssh\astro_oci" "ubuntu@astro:/var/backups/astro/*.age" "$HOME\ASTRO-copias\"
```

Os ficheiros estão cifrados.

## 5. Escolher o modelo de IA

Cria uma chave de API no fornecedor que escolheres e define lá um **limite de gastos**. Depois, **na VM**:

```bash
sudo astro modelo
sudo astro openclaw agent --message "Olá, quem és tu?"
```

O comando aceita Anthropic, OpenAI, Google e OpenRouter. A chave não aparece no ecrã. Podes trocar de fornecedor quando quiseres com o mesmo comando.

## 6. Conversar

Faz isto uma vez em cada dispositivo, com o Tailscale ligado.

1. **No PC**, abre o endereço do ASTRO no navegador e clica em **Pedir código**.
2. **Na VM**, escreve o comando que a página mostra, parecido com `sudo astro aprovar ABCD-EFGH`. O comando mostra os dados do pedido, em inglês. Confirma que o código é o mesmo e responde `y`. A página abre a conversa sozinha.
3. **No iPhone**, abre o mesmo endereço no Safari e repete.

Aprova só códigos que tenhas acabado de pedir: quem for aprovado fala com o ASTRO como se fosses tu.

Se adicionares a página ao ecrã principal do iPhone, ela pode pedir um código novo, porque o iOS separa os dados dessa versão dos do Safari.

## 7. Confirmar

**Na VM**:

```bash
sudo astro estado
sudo astro auditoria
sudo reboot
```

Espera 5 minutos, entra outra vez e corre `sudo astro estado`. Tem de estar tudo a funcionar sem teres feito nada.

Mostra no projeto o resultado de `sudo astro estado`. **Nunca** mostres o resultado de `sudo astro token` nem de `sudo astro copia chave`.
