# Criar a VM na OCI (tarefa 1.2)

Cria a única máquina do ASTRO dentro do Always Free. Os nomes dos menus podem variar com o idioma da consola.

## 0. Criar a conta, se ainda não existir

1. Registar em [oracle.com/cloud/free](https://www.oracle.com/cloud/free/), com os dados reais. A Oracle pede um cartão para verificar a identidade.
2. Escolher a **Home Region** com cuidado: não se pode mudar depois, e os recursos gratuitos só existem nela. Preferir uma região próxima com vários *Availability Domains*, como Frankfurt, para ter mais hipóteses de encontrar capacidade.
3. Ativar a autenticação de dois fatores.
4. Não carregar em **Upgrade** nem em **Pay As You Go**.

A conta começa com um período experimental de 30 dias com crédito. Durante esse período é possível criar máquinas maiores do que o limite gratuito. Não o fazer: no fim, as VM A1 acima do limite são desativadas e depois apagadas.

## Antes de começar

- **Conta:** não ativar Pay As You Go.
- **Região:** no canto superior direito, confirmar que está selecionada a região principal (*Home Region*). Fora dela, os recursos são pagos.
- **Máquinas existentes:** em **Compute > Instances**, confirmar que não há outra VM A1. O total gratuito é de 2 OCPU e 12 GB.

## 1. Criar a chave SSH

No **PC Windows**, abrir o **Windows Terminal (PowerShell)**:

```powershell
New-Item -ItemType Directory -Force "$HOME\.ssh" | Out-Null
ssh-keygen -t ed25519 -f "$HOME\.ssh\astro_oci" -C "astro-oci"
Get-Content "$HOME\.ssh\astro_oci.pub"
```

Definir uma frase-passe quando for pedida. O último comando mostra a chave **pública**, a única que se copia para a OCI. O ficheiro `astro_oci`, sem `.pub`, nunca se partilha.

## 2. Criar a rede

Criar a rede antes da VM. Com **Create new virtual cloud network** na página da VM, a opção de IPv4 público pode ficar bloqueada.

1. Em **Networking > Virtual cloud networks**, abrir **Start VCN Wizard** e escolher **Create VCN with Internet Connectivity**.
2. Dar o nome `astro-vcn`, manter os restantes valores e criar.

## 3. Criar a instância

Na [consola da OCI](https://cloud.oracle.com/), em **Compute > Instances > Create instance**:

| Campo | Valor |
| --- | --- |
| Name | `astro` |
| Image | Canonical Ubuntu 24.04, versão `aarch64` |
| Shape | Ampere, `VM.Standard.A1.Flex` |
| OCPU | 2 |
| Memory | 12 GB |
| Network | VCN existente `astro-vcn`, sub-rede existente **pública** |
| Public IPv4 | Atribuir |
| SSH keys | Colar a chave pública do passo 1 |
| Boot volume | 50 GB |

Antes de carregar em **Create**, confirmar que a imagem e a shape têm a indicação **Always Free-eligible**. Se aparecer um custo, parar e não criar.

**Se surgir "Out of capacity":** a configuração está certa, mas a Oracle não tem máquinas A1 livres nesse momento.

1. Tentar os outros *Availability Domains*.
2. Se todos falharem, usar **Save as stack** para guardar a configuração e repetir mais tarde, noutras horas do dia.
3. Não passar a conta para paga nem trocar de shape.

## 4. Limitar o SSH ao teu endereço

A porta 22 fica aberta só para o teu IP até o Tailscale estar a funcionar.

1. No PC, obter o IP público com `(Invoke-RestMethod https://api.ipify.org)`.
2. Na consola, abrir **Networking > Virtual Cloud Networks**, escolher `astro-vcn` e abrir a **Default Security List**.
3. Editar a regra de entrada TCP 22 e trocar `0.0.0.0/0` por `O_TEU_IP/32`.
4. Não acrescentar outras regras de entrada.

## 5. Confirmar

No PC, trocar `IP_DA_VM` pelo endereço público mostrado na consola:

```powershell
ssh -i "$HOME\.ssh\astro_oci" ubuntu@IP_DA_VM "uname -m; lsb_release -ds; nproc; free -g; df -h /"
```

O resultado deve mostrar `aarch64`, Ubuntu 24.04, 2 processadores, cerca de 12 GB de memória e cerca de 50 GB de disco.

## O que indicar no projeto

- A região e o resultado do passo 5.
- Se a conta ainda está no período experimental.

Não enviar a chave privada, a frase-passe nem a palavra-passe da OCI.
