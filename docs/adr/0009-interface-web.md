# 9. Interface web

**Estado:** aceite (2026-12-27)

## Contexto

O ASTRO precisa de uma página própria, igual no PC e no iPhone, com histórico comum. A página de controlo do OpenClaw existe, mas é administrativa e não tem a identidade do ASTRO.

## Decisão

- **Página estática servida pelo próprio Gateway**, em `/astro/`, pelo plugin `astro-web`. Não há outro serviço, outra porta nem outro login, e fica só na rede privada. Um servidor Next.js gastaria memória na VM sem trazer nada a esta página.
- **Cliente oficial do OpenClaw** (`@openclaw/gateway-client`), na versão do Gateway.
- **O histórico é o do Gateway.** A página não guarda conversas; por isso todos os dispositivos veem o mesmo.
- **Ligação por código curto.** A página mostra um código e o dono aprova-o na VM. Nos aparelhos da conta Tailscale do dono, isso faz-se sozinho ([decisão 18](0018-entrar-sem-codigo.md)). O token do Gateway nunca passa pelo navegador.
- **Chave por dispositivo**, criada no navegador e que não se consegue exportar. Retirar um dispositivo na VM corta-lhe o acesso; os do dono retiram-se também no Tailscale.
- **Acesso completo.** O Gateway só reconhece o dono, e só lhe dá a memória, com acesso de administrador.
- **Nada de fora.** A página recusa código, imagens e ligações de outros sítios. Um texto malicioso podia levar o modelo a mostrar uma imagem cujo endereço contivesse dados pessoais; aqui aparece só como ligação.
- **No telemóvel, conta com a rede e o ecrã a falharem.** Uma ligação calada mais de 45 segundos, ou que não responda ao voltar ao ecrã, larga-se e abre-se outra. Um envio cortado repete-se durante um minuto, com o mesmo identificador, e por isso não chega duas vezes. O fim de uma resposta perdido pelo caminho lê-se do histórico.
- **Com o teclado aberto, a página fica do tamanho do que se vê.** Até ao iOS 27.3, o Safari e o Brave tapam-na em vez de a encolher.
- **Um texto começado por `/` é uma mensagem.** Os comandos do OpenClaw não passam pela política do ASTRO.

## Limitações

- **A ligação por código usa um endereço do OpenClaw não documentado**, o mesmo da página de controlo. A versão está fixa e os testes confirmam-no; uma atualização pode obrigar a mudá-lo.
- **O título de cada conversa é o início da primeira mensagem** quando as contas de IA estão ligadas ([decisão 10](0010-modelos-de-ia.md)). Com uma chave de API, é escrito pelo modelo.
- **A conversa falada** está na [decisão 11](0011-palavra-astro.md).
- **Ainda não tem** forma de apagar ou mudar o nome de conversas. Os PDFs e as fotos vieram depois ([decisões](0023-documentos-e-fotos.md)).
- **Os testes usam o motor do Safari, não um iPhone.** Falta validar na VM, com o iPhone e o PC reais.
