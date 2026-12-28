# Ligar o Google Calendar e o Gmail ao ASTRO

Depois disto podes perguntar "o que tenho amanhã?" ou "há e-mails importantes?", e pedir "marca dentista na segunda às 15h" ou "responde à Ana que sim". Cada e-mail só sai depois de o autorizares.

É gratuito e não pede cartão. Se alguma página pedir para ativar faturação, para aí.

O texto dos e-mails e dos eventos que ele lê vai para a IA que estiver a responder (OpenAI, Cloudflare ou Anthropic).

## 1. Criar o acesso no Google

**No PC**, com a conta Google que tem o teu calendário e o teu e-mail:

1. Abre https://console.cloud.google.com/auth/overview/personal. Esta página cria um projeto só para ti. Se pedir um nome, escreve `ASTRO`. Se perguntar o tipo de utilizador, escolhe **Personal**.
2. Se pedir o tipo de aplicação, escolhe **Desktop app** (aplicação para computador).
3. No fim aparecem o **Client ID** e o **Client secret**. Deixa essa janela aberta, porque o segredo só aparece uma vez. Não o envies a ninguém, nem o coles numa conversa.

Se a página não mostrar o ID e o segredo, abre https://console.cloud.google.com/auth/clients e escolhe **Create client > Desktop app > Create**.

## 2. Ligar as duas API

Noutro separador, confirma no topo que o projeto é o mesmo e carrega em **Enable** (Ativar) em cada página:

- https://console.cloud.google.com/apis/library/gmail.googleapis.com
- https://console.cloud.google.com/apis/library/calendar-json.googleapis.com

## 3. Ligar ao ASTRO

1. **No PC**, abre o PowerShell e entra na VM:

   ```powershell
   ssh -i "$HOME\.ssh\astro_oci" ubuntu@astro
   ```

2. **Na VM**, corre:

   ```bash
   sudo astro google
   ```

3. Cola o Client ID e carrega em Enter. Cola o Client secret e carrega em Enter. O segredo não aparece no ecrã.
4. Aparece um endereço comprido. Copia-o para o browser **do PC**, escolhe a tua conta, **marca todas as caixas** e continua.
5. O browser mostra uma página que não abre, com um endereço que começa por `http://127.0.0.1`. É assim mesmo. Copia o endereço inteiro da barra e cola-o na VM.

No fim aparece `OK: Conta Google ligada`.

## 4. Experimentar

- "ASTRO, o que tenho no calendário esta semana?"
- "Marca um teste amanhã às 15h." Depois, vê no Google Calendar.
- "Tenho e-mails por ler?"
- "Envia um e-mail para mim mesmo a dizer olá." Tem de aparecer um pedido com o texto completo antes de sair.

## Se falhar

- **"Marca todas as caixas":** corre `sudo astro google` outra vez e marca-as todas na página do Google.
- **O Google recusa por uma API desligada:** falta o passo 2, ou o projeto escolhido era outro. Espera uns minutos depois de a ligar.
- **Funcionava e deixou de funcionar:** corre `sudo astro google testar`. Mudar a palavra-passe do Google retira o acesso, e basta repetir o passo 3.

Para tirar o acesso, corre na VM `sudo astro google desligar`. Os teus e-mails e eventos ficam como estão.
