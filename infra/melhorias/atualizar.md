# Deixar o ASTRO atualizar-se quando dizes que sim

Depois disto, quando houver uma versão nova já revista e testada, o ASTRO conta-te o que muda e pergunta se a instala. Cada atualização precisa do teu sim. Antes de mudar, ele guarda tudo, e se a versão nova não ficar a funcionar volta sozinho à anterior, com os dados de antes.

Só precisas de fazer isto uma vez. Não custa nada.

## 1. Criar o código no GitHub

O código só deixa a VM descarregar os pacotes construídos pelo GitHub. Não deixa ver nem mudar o código do projeto.

**No PC**, com a tua conta do GitHub:

1. Abre https://github.com/settings/personal-access-tokens/new
2. Em **Token name**, escreve `ASTRO atualizações`.
3. Em **Expiration**, escolhe **No expiration**. Se preferires um prazo, terás de repetir isto quando ele acabar.
4. Em **Repository access**, escolhe **Only select repositories** e depois só **LuanReis01/ASTRO**.
5. Em **Permissions**, em **Repository permissions**, procura **Actions** e escolhe **Read-only**. O GitHub junta sozinho **Metadata**. Não escolhas mais nada.
6. Carrega em **Generate token** e copia o código, que começa por `github_pat_`. Só aparece uma vez. Não o envies a ninguém, nem o coles numa conversa.

## 2. Guardá-lo na VM

1. **No PC**, abre o PowerShell e entra na VM:

   ```powershell
   ssh -i "$HOME\.ssh\astro_oci" ubuntu@astro
   ```

2. **Na VM**, corre:

   ```bash
   sudo astro atualizar
   ```

3. Cola o código e carrega em Enter. Ele não aparece no ecrã.

## 3. O que acontece depois

1. De meia em meia hora, a VM vê se o GitHub acabou de testar uma versão nova.
2. Se houver, o ASTRO escreve na conversa o que muda e pergunta se a instala.
3. Dizes que sim e autorizas no ecrã, ou por voz. O ASTRO fica alguns minutos sem responder.
4. Quando volta, conta como correu.

## Se algo falhar

| O que aparece | O que fazer |
| --- | --- |
| "O GitHub não aceitou o código" | Confirma o passo 5 e cria outro código |
| O ASTRO diz que voltou à versão anterior | Nada. Pede no projeto que vejam porquê |
| O ASTRO diz que não voltou por completo | Pede ajuda no projeto. Os dados de antes estão na VM, em `/var/lib/astro-atualizar/ponto` |

Para desligar, corre na VM `sudo astro atualizar desligar` e apaga o código em https://github.com/settings/personal-access-tokens
