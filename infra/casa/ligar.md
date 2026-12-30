# Ligar a luz e a Alexa ao ASTRO

Depois disto podes dizer "acende a luz", "põe a luz a 30%" ou "diz na Alexa que o jantar está pronto". A luz e a Alexa continuam a funcionar nas aplicações de sempre.

É gratuito e não precisa de equipamento novo. A luz e a Alexa ligam-se em separado, por qualquer ordem.

## Aparelhos novos

Junta o aparelho ao Smart Life, como sempre. O ASTRO encontra-o sozinho em cerca de um minuto e meio, avisa-te e manda a Alexa procurá-lo também. Não pede autorização, código nem QR: isso só volta a ser preciso se a ligação à conta se perder, e aí o ASTRO já sabe o código do utilizador e só falta ler o QR. Se não quiseres esperar, diz "Sincroniza os aparelhos".

Para a Alexa o encontrar, a skill **Smart Life** tem de estar ativa na aplicação Alexa, com a mesma conta. Faz-se uma vez: **Mais > Skills e jogos**, procura "Smart Life", ativa e entra com a conta do Smart Life.

Depois da primeira vez, também se liga ou religa uma conta na página do ASTRO: "Liga a Alexa" ou "Liga outra vez o Smart Life". Aparece um quadro na conversa com o que falta fazer. Para o Smart Life, abre a página no computador, porque é o telemóvel que lê o código.

O ASTRO controla luzes, tomadas, ventoinhas, estores e ar condicionado. Não abre portas, portões nem fechaduras.

## Câmaras

Uma câmara que esteja no Smart Life aparece na página, em **Dispositivos**. Carrega em **Ver agora** para ver a imagem desse momento. Só tu a vês: não passa pela IA nem fica guardada. As gravações antigas continuam na aplicação Smart Life. Câmaras de outras marcas não aparecem.

## Rotinas

Diz ao ASTRO, por exemplo: "Cria a rotina Boa noite: apaga a luz, desliga a tomada e diz na Alexa até amanhã." Ele mostra os passos e tu autorizas uma vez. Depois:

- Diz "Boa noite" ao ASTRO, e ela corre.
- Para correr sozinha: "Corre a rotina Boa noite todos os dias às 23h."
- "Que rotinas tenho?" mostra as do ASTRO e as que fizeste na aplicação Alexa. O ASTRO também corre as da Alexa, mas não as cria lá.

"Alexa, boa noite", dito à Alexa, só funciona com uma rotina feita na aplicação dela.

## Primeira vez

### 1. Entrar na VM

**No PC**, abre o PowerShell e cola:

```powershell
ssh -i "$HOME\.ssh\astro_oci" ubuntu@astro
```

### 2. Ligar a luz

1. **Na VM**, cola:

   ```bash
   sudo astro casa luz
   ```

   Na primeira vez descarrega cerca de 700 MB e demora alguns minutos.
2. **No telemóvel**, abre o Smart Life: separador **Eu**, roda dentada em cima, **Conta e segurança**, **Código do utilizador** (User Code). Escreve esse código na VM e carrega em Enter.
3. Aparece um código QR no PowerShell. Se não couber, aumenta a janela. **No telemóvel**, no ecrã principal do Smart Life, carrega em **+**, depois em **Ler** (Scan), aponta para o código e confirma.
4. **Na VM**, carrega em Enter. No fim aparece o nome da tua luz e `OK: Luz ligada`.

### 3. Ligar a Alexa

A Amazon só deixa entrar com códigos de uma aplicação de autenticação. Os que chegam por SMS não servem. No iPhone serve a aplicação **Palavras-passe**, que já vem instalada.

1. **No PC**, entra na tua conta na página da Amazon que usas com a Alexa. Abre **Conta > Início de sessão e segurança > Verificação em dois passos** e adiciona uma **aplicação de autenticação**. A Amazon mostra um código QR: lê-o com a câmara do iPhone e guarda-o em Palavras-passe.
2. **Na VM**, cola:

   ```bash
   sudo astro casa alexa
   ```

3. Escreve o e-mail e a palavra-passe da Amazon. A palavra-passe não aparece no ecrã. Depois, escreve os 6 algarismos que a aplicação mostra nesse momento.

No fim aparece o nome da tua Alexa e `OK: Alexa ligada`. A palavra-passe fica guardada na VM, porque a ligação precisa dela para se renovar. Não a escrevas em nenhuma conversa.

Esta ligação não é oficial da Amazon, e um dia pode deixar de funcionar até haver uma atualização.

## Experimentar

- "ASTRO, acende a luz." e "ASTRO, apaga a luz."
- "Põe a luz a 30%." Se a lâmpada tiver cores: "Põe a luz azul."
- "Diz na Alexa que o jantar está pronto."
- "Pede à Alexa para tocar música calma." Aqui aparece um pedido de autorização, porque uma ordem à Alexa também pode comprar ou telefonar.

## Se falhar

- **O Smart Life não aceita o código do utilizador:** confirma que não há espaços e que o copiaste da mesma conta que tem a luz.
- **O código QR expirou:** carrega em Enter e aparece outro.
- **Liga, mas não encontra a luz:** a lâmpada tem de aparecer e funcionar no Smart Life com o telemóvel fora do Wi-Fi de casa. Se só funcionar ao pé dela, é Bluetooth e precisa de uma central.
- **A Amazon não aceita os dados:** espera por um código novo na aplicação e repete.
- **Funcionava e deixou de funcionar:** corre `sudo astro casa testar`. Diz qual das duas falha. Depois pede ao ASTRO para a ligar outra vez.

Para desligar tudo e apagar as contas da VM: `sudo astro casa desligar`.
