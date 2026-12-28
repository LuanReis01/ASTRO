# Ligar o Google Calendar e o Gmail ao ASTRO

Depois disto podes perguntar "o que tenho amanhã?" ou "há e-mails importantes?", e pedir "marca dentista na segunda às 15h" ou "responde à Ana que sim". Cada e-mail só sai depois de o autorizares.

É gratuito e não pede cartão. Se alguma página pedir para ativar faturação, para aí.

O texto dos e-mails e dos eventos que ele lê vai para a IA que estiver a responder (OpenAI, Cloudflare ou Anthropic).

## 1. Criar o acesso no Google

**No PC**, com a conta Google que tem o teu calendário e o teu e-mail:

1. Abre https://console.cloud.google.com/auth/overview/personal. O Google cria um projeto próprio, chamado `personal-mode-app`, e não deixa escolher um que já exista.
2. No tipo de aplicação, escolhe **App para computador** (Desktop app) e, no nome, escreve `ASTRO`. Marca a caixa que diz que é para um agente de IA. Lê a política de dados e, se concordares, marca a caixa e cria.
3. Aparecem o **ID do cliente** e a **Chave secreta do cliente** (o segredo, que começa por `GOCSPX-`). Copia os dois para o Bloco de Notas, sem o guardar, porque o segredo só aparece uma vez. Não o envies a ninguém, nem numa imagem.

Se perderes o segredo, abre https://console.cloud.google.com/auth/clients, escolhe `ASTRO`, carrega no **ⓘ** em cima à direita e em **Add secret**. O Google só guarda dois: para criar outro, desativa e apaga primeiro um que o ASTRO não esteja a usar.

## 2. Ligar as duas API

Confirma no topo de cada página que o projeto é `personal-mode-app` e carrega em **Ativar** (Enable):

- https://console.cloud.google.com/apis/library/gmail.googleapis.com
- https://console.cloud.google.com/apis/library/calendar-json.googleapis.com

## 3. Ligar ao ASTRO

1. **No PC**, abre o PowerShell e corre:

   ```powershell
   ssh -t -i "$HOME\.ssh\astro_oci" ubuntu@astro "sudo astro google"
   ```

2. Se pedir **Enter passphrase**, é a frase da tua chave SSH. Ainda não é o ID.
3. Em **ID do cliente**, cola o ID e carrega em Enter. Em **Segredo do cliente**, cola o segredo e carrega em Enter. O segredo não aparece no ecrã.
4. Aparece um endereço comprido. Copia-o para o Chrome ou o Edge **do PC**, escolhe a tua conta, **marca todas as caixas** e continua.
5. O browser mostra uma página que não abre. É assim mesmo. Copia o endereço inteiro da barra, que começa por `http://127.0.0.1:8765/`, e cola-o no PowerShell. Se colares outro por engano, ele volta a perguntar. Não o envies a ninguém, porque contém um código de acesso.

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
