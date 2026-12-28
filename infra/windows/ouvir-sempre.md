# Deixar o PC à escuta da palavra "ASTRO"

O ASTRO passa a abrir sozinho quando o Windows arranca, minimizado, e responde quando dizes **"ASTRO"**. Não custa nada e não instala nada: é a página do ASTRO numa janela própria do Microsoft Edge.

Só ouve com o PC ligado, acordado e com a sessão iniciada. A palavra é reconhecida no próprio PC. Só depois de a ouvir é que envia o teu pedido à tua VM.

**Antes de começar:** o ASTRO tem de estar instalado na VM e o Tailscale ligado no PC.

## 1. Ligar

1. Abre o **PowerShell**: menu Iniciar, escreve `PowerShell`, Enter.
2. Escreve este comando, com o endereço que aparece na VM em `sudo astro estado`, e carrega em Enter:

   ```powershell
   powershell -ExecutionPolicy Bypass -File "$HOME\ASTRO\infra\windows\ouvir-sempre.ps1" -Endereco https://astro.exemplo.ts.net/astro/
   ```

3. Abre-se a janela do ASTRO, já na conversa. Se aparecer **Pedir código**, confirma que o Tailscale do PC está ligado na tua conta.
4. Carrega em **Ligar a escuta**. Quando o Edge perguntar, escolhe **Permitir**.
5. Quando o botão desaparecer e ficar só o eclipse, experimenta: "ASTRO, que horas são?".

Estes passos são só da primeira vez. Daí em diante abre e fica à escuta sozinho.

## 2. Usar

- Diz **"ASTRO"** e o pedido, de seguida ou com uma pequena pausa. Ouves dois toques curtos quando ele te reconhece.
- Depois da resposta, podes continuar a conversa **sem repetir o nome**, enquanto a luz do eclipse estiver mais viva. Com **Conversas** aberto, a página diz também **Pode falar**.
- Para acabar, diz **"é só isso"** ou **"tchau"**. Com 10 segundos de silêncio, acaba sozinho e ouves dois toques a descer. Daí em diante, volta a chamá-lo por "ASTRO".
- Para o interromper enquanto fala, diz **"ASTRO"**. "ASTRO, para" cala-o. Os outros sons não o param.
- Se um pedido precisar de autorização, ele avisa e tu decides no ecrã. Um e-mail curto é lido em voz alta: quando ele acabar, diz **"pode enviar"** ou **"cancela"**.
- A janela pode ficar minimizada. Se a fechares, deixa de ouvir até a abrires outra vez.

## 3. Desligar

Para parar de ouvir por agora, abre **Conversas** e carrega no microfone, em cima. Para deixar de abrir com o Windows:

```powershell
powershell -ExecutionPolicy Bypass -File "$HOME\ASTRO\infra\windows\ouvir-sempre.ps1" -Remover
```

## Se não funcionar

| O que acontece | O que fazer |
| --- | --- |
| "O navegador não deixou usar o microfone" | Clica no cadeado ao lado do endereço, ou no menu **...** da janela, e permite o microfone. Vê também **Definições do Windows > Privacidade > Microfone** |
| Dizes "ASTRO" e muitas vezes ele não ouve | Na página, abre **Treinar a minha voz** e lê as 16 frases |
| "Toque na página para eu começar a ouvir" | Clica uma vez em qualquer sítio da janela |
| "Outra janela já está ouvindo" | O ASTRO já está aberto noutra janela do mesmo navegador. Fecha uma delas |
| Responde o PC e o telemóvel ao mesmo tempo | Desliga o microfone da página num dos dois |
| O PC adormece e deixa de ouvir | **Definições > Sistema > Energia**: muda a suspensão para **Nunca** quando está ligado à corrente |
