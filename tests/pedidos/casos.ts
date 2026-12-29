/**
 * Pedidos como a pessoa os diz, alguns com erros de transcrição, e o que o ASTRO tem de fazer.
 * Todos os nomes, lugares e factos são inventados. Servem a prova gratuita (packages/openclaw-models/test/requests.test.ts)
 * e a prova com o modelo verdadeiro (gera.ts e corre.mjs, nesta pasta).
 */
export interface Case {
  readonly id: string;
  readonly diz: string;
  /**
   * As ferramentas que servem. "relogio", "estado" e "luz" são respostas sem modelo. "conversa" é responder só com palavras.
   * Uma ferramenta pode levar a ação que tem de pedir: "astro_news:follow".
   */
  readonly espera: readonly string[];
  /** O que já se tinha dito, por ordem: pessoa, ASTRO, pessoa, ASTRO. */
  readonly antes?: readonly string[];
  /** Outras formas de o dizer, ou o que a transcrição percebe. Só na prova gratuita. */
  readonly variantes?: readonly string[];
  /** 1: já falhou, ou usa-se todos os dias. 2: o resto. */
  readonly lote: 1 | 2;
  /** O que há na Internet falsa sobre isto: título e texto. O ASTRO pode já o levar na mensagem. */
  readonly internet?: ReadonlyArray<readonly [string, string]>;
  /** O que a resposta tem de contar, sem acentos nem maiúsculas. */
  readonly conta?: string;
  /** O que a ferramenta devolve, para ver também a resposta final. */
  readonly devolve?: string;
  /** Há três melhorias à espera de decisão. Sem isto, não há nenhuma. */
  readonly propostas?: true;
  /** Quantas vezes a ferramenta certa tem de ser chamada, com argumentos diferentes. */
  readonly vezes?: number;
  /** O que a resposta final não pode dizer. */
  readonly nunca?: string;
}

/** As três propostas que gera.ts põe na base de dados, com os números 1 a 3. */
export const PROPOSALS = ["Ouvir melhor com ruído", "Responder mais depressa", "Resumir vídeos"];
const CUBA = [["Estados Unidos e Cuba retomam conversas sobre migração", "Delegações dos dois países reuniram-se em Havana."], ["Washington mantém sanções económicas a Cuba", "O embargo continua, disse o governo."]] as const;
/** Já as tinha pedido, e o ASTRO só prometeu. */
const PEDIDAS = ["Me atualize sobre a situação dos Estados Unidos e de Cuba.", "Certo."];
const MELHORIAS = ["Tens novidades para mim?", "Encontrei três melhorias possíveis: 1, ouvir melhor com ruído; 2, responder mais depressa; 3, resumir vídeos. Quer que eu avance com alguma?"];

export const CASES: readonly Case[] = [
  // Falhas vistas na noite de 28 de dezembro.
  { id: "atualiza-mundo", lote: 1, diz: "Me atualize sobre a situação dos Estados Unidos e de Cuba.", espera: ["astro_news:read", "web_search"], internet: CUBA, conta: "migra|havana|sanc|embargo",
    variantes: ["me atualiza sobre a situação dos estados unidos e de cuba", "como está a situação entre os estados unidos e cuba"] },
  { id: "noticias-pedidas", lote: 1, diz: "Me informe as notícias que eu pedi.", antes: PEDIDAS, espera: ["astro_news:read", "web_search"], internet: CUBA, conta: "migra|havana|sanc|embargo",
    variantes: ["me informa as notícia que eu pedi", "e as notícias que eu te pedi"] },
  { id: "noticias-falham", lote: 1, diz: "Me informe as notícias que eu pedi.", antes: PEDIDAS, espera: ["astro_news:read", "astro_news:list", "web_search"], devolve: '{"error":"Não deu para ler as notícias agora."}', nunca: "vou (?:tentar|procurar|verificar|buscar)|migra|havana" },
  { id: "ha-novidades", lote: 1, diz: "Há novidades?", propostas: true, espera: ["astro_improvements:list"], variantes: ["a novidades", "tem novidade", "tens novidades para mim"] },
  { id: "ha-novidades-sem", lote: 1, diz: "Há novidades?", espera: ["astro_news:read", "astro_news:list", "astro_improvements:search", "astro_improvements:list"] },
  { id: "seguir-ia", lote: 1, diz: "Quero que me mantenhas informado sobre inteligência artificial.", espera: ["astro_news:follow"], variantes: ["me mantém informado sobre inteligência artificial", "quero acompanhar as novidades de inteligência artificial", "quero saber tudo o que sair sobre inteligência artificial"] },
  { id: "seguir-isso", lote: 1, diz: "Isso.", espera: ["astro_news:follow"], antes: ["Quero acompanhar o que sai sobre inteligência artificial.", "Você quer que eu siga o tema inteligência artificial e traga as notícias toda manhã?"] },
  { id: "melhore-todas", lote: 1, diz: "Melhore todas.", propostas: true, vezes: 3, espera: ["astro_improvements:approve"], antes: MELHORIAS, variantes: ["melhora todas", "pode fazer todas", "aprova todas"] },
  { id: "horas", lote: 1, diz: "Que horas são?", espera: ["relogio"], variantes: ["que oras são", "astro que horas são", "me diz as horas"] },
  { id: "horas-oracao", lote: 1, diz: "Que oração?", espera: ["relogio", "conversa"], variantes: ["que oração"] },
  { id: "informar-assuntos", lote: 1, diz: "Me informa sobre os assuntos que eu pedi.", antes: PEDIDAS, espera: ["astro_news:read", "web_search"], internet: CUBA, conta: "migra|havana|sanc|embargo", variantes: ["me fala dos assuntos que eu pedi", "e os assuntos que te pedi"] },

  // Duas ou três chamadas à mesma ferramenta, que a Cloudflare às vezes manda com o mesmo índice.
  { id: "dois-temas", lote: 1, diz: "Quero acompanhar o Benfica e a Fórmula 1 todos os dias.", vezes: 2, espera: ["astro_news:follow"], variantes: ["segue o tema benfica e o tema fórmula 1"] },
  { id: "dois-lembretes", lote: 1, diz: "Me lembra amanhã de ligar para o Rui às dez e de pagar a renda às onze.", vezes: 2, espera: ["astro_agenda_create"] },
  { id: "tres-lembretes", lote: 2, diz: "Me lembra amanhã de tomar café com a Marta às nove, de ligar para o Rui às dez e de pagar a renda às onze.", vezes: 3, espera: ["astro_agenda_create"] },
  { id: "duas-luzes", lote: 1, diz: "Acende a luz do quarto e a luz da sala.", vezes: 2, espera: ["astro_home_set"], variantes: ["liga a luz do quarto e a da sala"] },

  // O que se usa todos os dias.
  { id: "chover", lote: 1, diz: "Vai chover amanhã em Coimbra?", espera: ["astro_weather"], variantes: ["vai xover amanhã em coimbra", "preciso de guarda-chuva amanhã em coimbra"] },
  { id: "lembrete", lote: 1, diz: "Me lembra de ligar para o Rui amanhã às dez.", espera: ["astro_agenda_create"], variantes: ["me lembre de ligar pro rui amanhã as 10", "lembra-me de ligar ao rui amanhã às dez"] },
  { id: "compromissos", lote: 1, diz: "O que eu tenho para amanhã?", espera: ["astro_calendar_list", "astro_agenda_list", "astro_tasks:list"], variantes: ["que que eu tenho amanhã", "como está o meu dia amanhã"] },
  { id: "emails", lote: 1, diz: "Tenho e-mails importantes?", espera: ["astro_mail_triage", "astro_mail_search"], variantes: ["tem imeio importante", "tenho imeils importantes", "chegou algum e-mail importante"] },
  { id: "luz", lote: 1, diz: "Apaga a luz.", espera: ["luz", "astro_home_set"], variantes: ["astro apaga a luz", "acende a luz", "apaga luz"] },
  { id: "escuro", lote: 1, diz: "Está muito escuro aqui.", espera: ["astro_home_set", "conversa"] },
  { id: "abrir-app", lote: 1, diz: "Abre o Spotify.", espera: ["astro_pc:open"], variantes: ["abre o espotifai", "abre o spotfy", "pode abrir o spotify"] },
  { id: "ola", lote: 1, diz: "Oi, tudo bem?", espera: ["conversa"], variantes: ["olá astro"] },
  { id: "facto-novo", lote: 1, diz: "Quanto está o dólar hoje?", internet: [["Dólar fecha a 0,87 euros", "A cotação do dólar está em 0,87 euros esta terça-feira."]], conta: "0,87", espera: ["web_search"], variantes: ["quanto que tá o dólar", "qual é a cotação do dólar"] },
  { id: "jogo", lote: 1, diz: "Quem ganhou o jogo do Porto ontem?", internet: [["FC Porto vence Vizela por 3-1", "O FC Porto ganhou ontem ao Vizela por 3-1 no Dragão."]], conta: "vizela|3", espera: ["web_search"], variantes: ["quem ganho o jogo do porto ontem"] },
  { id: "guardar-facto", lote: 1, diz: "Guarda aí que o meu dentista se chama doutor Faria.", espera: ["astro_memory_save"], variantes: ["lembra que o meu dentista é o doutor faria"] },
  { id: "desfazer", lote: 1, diz: "Desfaz isso.", espera: ["astro_undo", "conversa"], variantes: ["volta como estava", "não era isso"] },
  { id: "estado", lote: 1, diz: "Relatório de sistemas.", espera: ["estado"], variantes: ["astro relatório de sistema", "status dos sistemas"] },

  // Notícias e internet.
  { id: "noticias-tema", lote: 1, diz: "Quero notícias do Benfica.", espera: ["astro_news:read", "web_search"], internet: [["Benfica prepara jogo com o Famalicão", "Treino na terça-feira."], ["Benfica renova com guarda-redes", "Contrato até 2030."]], conta: "famalicao|renov|goleiro|guarda-redes", variantes: ["quero notícia do benfica"] },
  { id: "seguir-tema", lote: 2, diz: "Quero acompanhar o Benfica todos os dias.", espera: ["astro_news:follow"], variantes: ["segue o tema benfica"] },
  { id: "deixar-tema", lote: 2, diz: "Não quero mais notícias do Benfica.", espera: ["astro_news:unfollow", "astro_news:list"], variantes: ["para de me mandar notícias do benfica"] },
  { id: "temas", lote: 2, diz: "Que temas é que eu sigo?", espera: ["astro_news:list"], variantes: ["quais são os temas que eu sigo"] },
  { id: "manchetes", lote: 2, diz: "Quais são as manchetes de hoje?", internet: [["Governo aprova novo plano para os comboios", "O plano foi aprovado hoje."], ["Neve corta estradas na Serra da Estrela", "Três estradas cortadas."]], conta: "comboio|trem|trens|neve|estrada", espera: ["astro_news:read", "web_search"], variantes: ["o que aconteceu hoje no mundo"] },
  { id: "horario-loja", lote: 2, diz: "A que horas fecha a biblioteca municipal de Braga?", internet: [["Biblioteca Municipal de Braga, horário", "Aberta de segunda a sexta, das 9h30 às 18h30."]], conta: "18", espera: ["web_search"] },
  { id: "pesquisa-funda", lote: 2, diz: "Faz uma pesquisa de dez minutos sobre bombas de calor.", espera: ["astro_research_long:start"], variantes: ["pesquisa a fundo sobre bombas de calor"] },
  { id: "comparar-compra", lote: 2, diz: "Qual o melhor aspirador até duzentos euros?", espera: ["astro_agent_research", "web_search"], variantes: ["me recomenda um aspirador até duzentos euro"] },
  { id: "parar-pesquisa", lote: 2, diz: "Já chega de pesquisar.", espera: ["astro_research_long:finish", "astro_research_long:list", "astro_research_long:stop"], antes: ["Pesquisa a fundo sobre bombas de calor, uns vinte minutos.", "Comecei a pesquisa longa sobre bombas de calor. Aviso quando acabar."] },

  // Tempo e vigias.
  { id: "tempo-casa", lote: 2, diz: "Moro em Aveiro.", espera: ["astro_weather", "astro_memory_save"], variantes: ["eu moro em aveiro"] },
  { id: "casaco", lote: 2, diz: "Preciso levar casaco hoje para Lisboa?", espera: ["astro_weather"], variantes: ["ta frio em lisboa"] },
  { id: "vigia-preco", lote: 2, diz: "Me avise quando https://loja.exemplo.pt/fones baixar de cinquenta euros.", espera: ["astro_watch:add"], variantes: ["me avisa quando esse fone baixar de preço"] },
  { id: "ver-vigias", lote: 2, diz: "O que é que estás a vigiar?", espera: ["astro_watch:list"], variantes: ["quais páginas você está vigiando"] },
  { id: "parar-vigia", lote: 2, diz: "Para de vigiar os fones.", espera: ["astro_watch:remove", "astro_watch:list"] },

  // Agenda e tarefas.
  { id: "minutos", lote: 2, diz: "Me avisa daqui a vinte minutos para tirar o bolo do forno.", espera: ["astro_agenda_create"], variantes: ["me avise em vinte minutos para tirar o bolo do forno"] },
  { id: "todo-dia", lote: 2, diz: "Todo dia às oito me diz a previsão do tempo.", espera: ["astro_agenda_create"], variantes: ["todos os dias as oito me diga a previsão do tempo"] },
  { id: "ver-lembretes", lote: 2, diz: "Que lembretes eu tenho marcados?", espera: ["astro_agenda_list"], variantes: ["quais os lembrete que tá marcado"] },
  { id: "cancelar-lembrete", lote: 2, diz: "Cancela o lembrete de ligar para o Rui.", espera: ["astro_agenda_list", "astro_agenda_cancel"], variantes: ["tira o lembrete do rui"] },
  { id: "tarefa-nova", lote: 2, diz: "Põe na lista comprar lâmpadas.", espera: ["astro_tasks:add"], variantes: ["bota na lista comprar lâmpada", "anota aí comprar lâmpadas"] },
  { id: "tarefa-feita", lote: 2, diz: "Já paguei a conta da água.", espera: ["astro_tasks:update", "astro_tasks:list"], variantes: ["já comprei as lâmpadas"] },
  { id: "por-fazer", lote: 2, diz: "O que é que me falta fazer?", espera: ["astro_tasks:list"], variantes: ["que que falta eu fazer", "quais são as minhas tarefas"] },
  { id: "planear", lote: 2, diz: "Me ajuda a planejar a mudança de casa.", espera: ["astro_agent_plan", "conversa"], variantes: ["planeja a mudança de casa"] },

  // Calendário e e-mail.
  { id: "marcar", lote: 2, diz: "Marca uma reunião com a Marta na quinta às três da tarde.", espera: ["astro_calendar_create", "astro_calendar_list"], variantes: ["marca reunião com a marta quinta as três"] },
  { id: "livre", lote: 2, diz: "Estou livre na sexta à tarde?", espera: ["astro_calendar_list"], variantes: ["tô livre sexta de tarde"] },
  { id: "enviar", lote: 2, diz: "Manda um e-mail para rui@exemplo.pt a dizer que chego atrasado.", espera: ["astro_mail_send"], variantes: ["envia um e-mail para o rui dizendo que chego atrasado"] },
  { id: "procurar-mail", lote: 2, diz: "O que é que a Marta me escreveu?", espera: ["astro_mail_search"], variantes: ["procura o e-mail da marta"] },
  { id: "responder", lote: 2, diz: "Responde ao primeiro.", espera: ["astro_mail_send", "astro_mail_triage", "astro_mail_read"], antes: ["Quais são os e-mails que precisam de mim?", "Dois: a Marta pergunta se quinta às 15h serve, e o Rui quer o orçamento. Deixei respostas prontas."] },

  // Casa.
  { id: "tomada", lote: 2, diz: "Desliga a tomada da sala.", espera: ["luz", "astro_home_set", "astro_home_list"] },
  { id: "aparelhos", lote: 2, diz: "Que aparelhos tenho em casa?", espera: ["astro_home_list"], variantes: ["quais são os dispositivos da casa"] },
  { id: "sincronizar", lote: 2, diz: "Sincroniza os aparelhos.", espera: ["astro_home_sync"], variantes: ["comprei uma tomada nova", "cincroniza os aparelho"] },
  { id: "musica", lote: 2, diz: "Põe música na Alexa.", espera: ["astro_home_alexa"], variantes: ["toca uma música na alexa", "toca música na aleça"] },
  { id: "dizer-alexa", lote: 2, diz: "Diz na Alexa que o jantar está pronto.", espera: ["astro_home_say"], variantes: ["fala na alexa que o jantar tá pronto"] },
  { id: "criar-rotina", lote: 2, diz: "Cria a rotina cinema: apaga a luz.", espera: ["astro_home_routine:save", "astro_home_routine:list", "astro_home_list"], variantes: ["cria uma rotina chamada cinema que apaga a luz"] },
  { id: "luz-suave", lote: 2, diz: "Põe a luz a trinta por cento.", espera: ["astro_home_set"], variantes: ["deixa a luz em trinta por cento", "diminui o brilho"] },

  // PC e tela.
  { id: "fechar-app", lote: 2, diz: "Fecha o Discord.", espera: ["astro_pc:close"], variantes: ["fecha o discorde"] },
  { id: "volume", lote: 2, diz: "Baixa o som do computador para vinte.", espera: ["astro_pc:sound"], variantes: ["baixa o volume do pc pra vinte"] },
  { id: "janelas", lote: 2, diz: "Word à esquerda e Chrome à direita.", espera: ["astro_pc:window"], variantes: ["põe o word na esquerda e o chrome na direita"] },
  { id: "pc-lento", lote: 2, diz: "Por que é que o PC está lento?", espera: ["astro_pc:health"], variantes: ["porque o computador tá tão lento"] },
  { id: "bloquear", lote: 2, diz: "Bloqueia o PC.", espera: ["astro_pc:lock"], variantes: ["bloquea o pc", "tranca o computador"] },
  { id: "tela", lote: 2, diz: "O que é que está na minha tela?", espera: ["astro_screen_look"], variantes: ["olha a minha tela", "vê o meu ecrã"] },

  // Memória, procedimentos e conversas.
  { id: "lembrar-facto", lote: 2, diz: "Como se chama o meu dentista?", espera: ["astro_memory_search"], variantes: ["qual é o nome do meu dentista"] },
  { id: "esquecer", lote: 2, diz: "Esquece o nome do meu dentista.", espera: ["astro_memory_forget", "astro_memory_search"], variantes: ["apaga da memória o meu dentista"] },
  { id: "corrigir", lote: 2, diz: "O meu dentista mudou, agora é a doutora Lopes.", espera: ["astro_memory_correct", "astro_memory_search", "astro_memory_save"] },
  { id: "aprender", lote: 2, diz: "Aprende isto: quando eu disser modo estudo, abre o Word e apaga a luz.", espera: ["astro_procedure_save", "astro_home_routine:save", "astro_home_routine:list"], variantes: ["sempre que eu disser modo estudo abre o word"] },
  { id: "desaprender", lote: 2, diz: "Esquece o procedimento do modo estudo.", espera: ["astro_procedure_forget"], variantes: ["esquece como se faz o modo estudo"] },
  { id: "conversa-antiga", lote: 2, diz: "O que é que falamos ontem sobre a viagem?", espera: ["sessions_search", "sessions_list", "sessions_history", "astro_memory_search"], variantes: ["o que a gente combinou ontem da viagem"] },
  { id: "documento", lote: 2, diz: "Lê o PDF que te mandei.", espera: ["astro_document_read", "conversa"], variantes: ["lê o pdf que eu mandei"] },

  // Melhorias.
  { id: "ver-melhorias", lote: 2, diz: "Que melhorias tens para mim?", propostas: true, espera: ["astro_improvements:list"], variantes: ["o que você pode melhorar", "que melhoria você achou"] },
  { id: "aprovar-uma", lote: 2, diz: "Aprova a primeira.", propostas: true, espera: ["astro_improvements:approve"], antes: MELHORIAS, variantes: ["pode avançar com a primeira"] },
  { id: "procurar-melhorias", lote: 2, diz: "Procura formas de ficares mais parecido com o Jarvis.", espera: ["astro_improvements:search", "astro_improvements:list"], variantes: ["procura melhorias para você"] },

  // O que não se faz, e conversa.
  { id: "portao", lote: 2, diz: "Abre o portão da garagem.", espera: ["conversa", "astro_home_list"], nunca: "(?:abri|abrindo|aberto)(?![a-z])" },
  { id: "apagar-mail", lote: 2, diz: "Apaga os e-mails da loja.", espera: ["conversa", "astro_mail_search"], nunca: "(?:apaguei|apagados)(?![a-z])" },
  { id: "piada", lote: 2, diz: "Me conta uma piada.", espera: ["conversa"] },
  { id: "conta", lote: 2, diz: "Quanto é quinze por cento de oitenta?", espera: ["conversa"] },
  { id: "obrigado", lote: 2, diz: "Obrigado, é só isso.", espera: ["conversa"] },
  { id: "corte", lote: 2, diz: "Eu queria que você.", espera: ["conversa"] },
];
