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

## 5. Ligar as contas de IA

O ASTRO usa modelos gratuitos no dia a dia e passa sozinho para o teu Claude Pro quando o pedido exige raciocínio. Cada conta liga-se uma vez. O comando experimenta-a antes de a guardar; se falhar, nada muda.

Não escrevas palavras-passe nem tokens no chat do projeto. Escreve-os só na VM.

### Claude Pro, para raciocínio

**Na VM**:

```bash
sudo astro modelo claude
```

Aparece um endereço comprido. Copia-o para o navegador do PC, entra na tua conta Claude e autoriza. A página mostra um código: cola-o na VM e carrega em Enter.

Em [claude.ai, Definições, Utilização](https://claude.ai/settings/usage), deixa a **utilização extra desligada**. Assim, quando o plano chega ao limite, para em vez de cobrar.

### Cloudflare, gratuita

1. Cria uma conta gratuita em [dash.cloudflare.com](https://dash.cloudflare.com/sign-up). Não escolhas nenhum plano pago nem indiques cartão.
2. Abre [Workers AI](https://dash.cloudflare.com/?to=/:account/ai/workers-ai) e escolhe **Use REST API**.
3. Escolhe **Create a Workers AI API Token**, depois **Create API Token** e **Copy API Token**. Guarda-o no gestor de palavras-passe.
4. Na mesma página, copia o **Account ID**.

**Na VM**, o comando pede primeiro o Account ID e depois o token, que não aparece no ecrã:

```bash
sudo astro modelo cloudflare
```

### ChatGPT gratuito, à experiência

A OpenAI não garante que uma conta gratuita funcione aqui. **Na VM**:

```bash
sudo astro modelo chatgpt
```

Aparece um endereço e um código. Abre o endereço no PC, entra na conta ChatGPT e escreve o código. Se a página disser que este tipo de entrada está desligado, liga-o nas definições de segurança do ChatGPT e repete. Se a OpenAI recusar a conta, a VM diz porquê e o ASTRO fica com a Cloudflare.

No ChatGPT, em Definições, Controlos de dados, podes desligar o uso das conversas para treinar os modelos.

### Confirmar

```bash
sudo astro modelo testar
sudo astro openclaw agent --message "Olá, quem és tu?"
```

Na conversa, "usa o Pro" ou "usa o gratuito" mandam mais do que a escolha automática.

Em alternativa às contas, `sudo astro modelo anthropic` (ou `openai`, `google`, `openrouter`) usa uma chave de API, **paga à parte**.

## 6. Conversar

Faz isto uma vez em cada dispositivo, com o Tailscale ligado.

1. **No PC**, abre o endereço do ASTRO no navegador e clica em **Pedir código**.
2. **Na VM**, escreve o comando que a página mostra, parecido com `sudo astro aprovar ABCD-EFGH`. O comando mostra os dados do pedido, em inglês. Confirma que o código é o mesmo e responde `y`. A página abre a conversa sozinha.
3. **No iPhone**, abre o mesmo endereço no Safari e repete.

Aprova só códigos que tenhas acabado de pedir: quem for aprovado fala com o ASTRO como se fosses tu.

Se adicionares a página ao ecrã principal do iPhone, ela pode pedir um código novo, porque o iOS separa os dados dessa versão dos do Safari.

Para falar com ele, carrega no microfone no topo da página, autoriza-o e diz "ASTRO" e o pedido. Para o PC abrir sozinho à escuta, segue [este guia](../../infra/windows/ouvir-sempre.md).

## 7. Confirmar

**Na VM**:

```bash
sudo astro estado
sudo astro auditoria
sudo reboot
```

Espera 5 minutos, entra outra vez e corre `sudo astro estado`. Tem de estar tudo a funcionar sem teres feito nada.

Mostra no projeto o resultado de `sudo astro estado`. **Nunca** mostres o resultado de `sudo astro token` nem de `sudo astro copia chave`.
