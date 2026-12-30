import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { stumbles } from "../src/classify.ts";
import { createRouter } from "../src/router.ts";

const EVERYDAY = [
  "Olá, tudo bem?", "Bom dia, ASTRO", "Que horas são?", "Vai chover amanhã em Lisboa?", "Obrigado!",
  "Acende a luz da sala", "Apague as luzes do quarto", "Põe o ar condicionado a 22 graus", "Fecha os estores às 20h",
  "Cria uma automação para ligar as luzes ao pôr do sol", "Programa o aquecimento para as 7 da manhã", "Programa a máquina de café para as 8",
  "O que tenho na agenda hoje?", "Quais são os meus compromissos de amanhã?", "Marca uma reunião com a Ana na terça às 15h",
  "Cria um lembrete para pagar a renda", "Me lembre de ligar para o dentista", "Faz uma lista de compras com leite e ovos",
  "Qual é a capital da Austrália?", "Quanto é 15% de 80?", "Como se diz obrigado em japonês?", "Conta uma piada",
  "Quem ganhou o jogo ontem?", "Qual é a cor do meu carro?", "Traduz para inglês: até logo", "Quantos anos tem o meu filho?",
  "Sugere um filme para hoje à noite", "Que programa dá na televisão às 21h?", "Guarda que gosto de café sem açúcar",
  "Quando é a consulta do dentista?", "Põe um alarme para as 7", "Que plano tenho para sábado?", "Escreve uma mensagem à Rita a dizer que vou chegar tarde",
  "Qual é a palavra-passe da Wi-Fi?", "Liga o aspirador", "Quanto falta para o Natal?",
  "Desliga tudo, vou dormir", "Baixa a temperatura do quarto", "Tranca a porta da frente", "Está alguém em casa?",
  "A que horas tenho o dentista?", "Estou livre na sexta à tarde?", "Adia a reunião das 10 para as 11",
  "Me avisa daqui a 20 minutos", "Quantos quilómetros são 10 milhas?", "Quem escreveu Os Maias?",
  "O que significa procrastinar?", "Como está o trânsito para o Porto?", "Qual o meu plano de internet?",
  "Recomenda um restaurante italiano", "Preciso de um táxi", "Quero ouvir jazz",
  "Cria um evento no sábado: jantar com os pais", "Faz as contas: 45 mais 120", "Como faço arroz de pato?",
  "Que tabela de marés há hoje?", "Resume as notícias de hoje", "Adiciona pão à lista", "Tens algum lembrete meu?",
  "Que apps tenho no telemóvel?", "O site das Finanças está em baixo?", "Quero ver o programa do Ricardo",
  "Manda um e-mail à Joana a confirmar o almoço", "Quando é que renova o meu contrato da luz?",
  "Boa noite, até amanhã", "Desliga a televisão daqui a uma hora", "Pode apagar a luz do corredor?",
  "Consegues aumentar o volume?", "A máquina de lavar já acabou?", "Que dia é hoje?",
  "Tenho alguma coisa marcada para quinta?", "Cancela o jantar de sábado", "Lembra-me de levar o lixo",
  "Qual o telefone da farmácia?", "Quantas calorias tem uma banana?", "Em que ano nasceu Pessoa?",
  "Quanto custa um bilhete de metro?", "Põe a tocar os Xutos", "Diz-me uma curiosidade",
  "Como está o tempo no Porto?", "Pode me dizer a cotação do dólar?", "O que vou jantar?",
  "Marca corte de cabelo para sexta", "Sabes onde deixei as chaves?", "Quem é o presidente do Brasil?",
  "O jogo do Benfica é a que horas?", "Traduz esta palavra: saudade", "Preciso de acordar às 6", "Oi ASTRO",
  "Aumenta o aquecimento dois graus", "As luzes da cozinha estão acesas?", "Abre o portão da garagem",
  "O que tenho amanhã de manhã?", "Move o ginásio para as 19h", "Anota que preciso comprar pilhas",
  "Qual a distância da Terra à Lua?", "Como se escreve exceção?", "Envia um SMS ao João",
  "Que filmes estão no cinema?", "Quanto tempo se coze um ovo?", "Lê as minhas mensagens", "Toca o meu podcast",
  "Qual é a previsão para domingo?", "Fala mais devagar", "Repete, por favor", "Quem me ligou hoje?",
  "Escreva uma nota: comprar tinta", "Já tranquei a porta?", "Cria um evento para o aniversário da mãe",
  "Faz uma chamada para o Pedro", "Faz-me um café", "Oi, você está aí?", "Põe a máquina a lavar às 22h",
  "Liga a ventoinha", "Tenho aulas hoje?", "Muda a consulta para segunda", "Quem inventou o telefone?",
  "Qual é o feriado mais próximo?", "Diz à Marta que já saí", "Quantos euros são 100 reais?",
  "Qual o horário do supermercado?", "Que música está a tocar?", "A bateria do carro está carregada?",
  "Ativa o modo cinema na sala", "Traz-me as notícias do dia", "Como se chama a minha gata?", "Reduz o brilho",
  "Eu quero que você tenha acesso e autorização a essas questões, eu só recuso que você utilize os meus dados bancários.",
  "Quero que guarde os meus dados pessoais em segredo", "Pode ver se ainda tenho dados móveis?",
  "Está frio lá fora?", "Quero acompanhar o Benfica e a Fórmula 1 todos os dias",
];
const COMPLEX = [
  "Analisa as minhas despesas deste mês e diz onde posso poupar", "Faça uma análise do mercado de carros elétricos em Portugal",
  "Cria uma planilha com o orçamento da casa", "Faz-me uma folha de cálculo para controlar as despesas", "Preciso de uma tabela com fórmulas para o IVA", "Corrige a fórmula e explica-me o erro",
  "Cria um esquema da rede da minha casa", "Desenhe um diagrama do fluxo de vendas", "Monta um mapa mental sobre a Revolução Francesa",
  "Cria uma aplicação para gerir tarefas", "Desenvolva um aplicativo de receitas", "Quero um site para o meu café",
  "Escreve um script em Python que renomeie ficheiros", "Corrige este código que dá erro na linha 3", "Faz um programa que calcule juros",
  "Compara o crédito a 30 anos com o de 40 anos", "Compare estes dois contratos", "Quais são os prós e contras de comprar casa agora?",
  "Prepara uma apresentação sobre energia solar", "Elabora um relatório sobre as vendas do trimestre", "Faz um plano de estudos para o exame de matemática",
  "Cria um plano de negócios para uma padaria", "Escreva uma proposta comercial para um cliente", "Explica-me em detalhe como funciona uma bomba de calor",
  "Avalia se compensa trocar de carro", "Otimiza esta consulta SQL", "Investiga a fundo as opções de seguro de saúde",
  "Me ajuda a montar uma estratégia de investimento", "Faz uma simulação do empréstimo da casa", "Desenvolve a arquitetura de uma API de pagamentos",
  "Gera um cronograma para as obras da cozinha",
  "Quero que estudes as três propostas e me digas a melhor", "Preciso de organizar as finanças da família num Excel",
  "Consegues fazer uma app para o meu negócio?", "Ajuda-me a escrever a minha tese", "Vê o que está mal neste código",
  "Dá-me um plano de treino para 12 semanas", "Planeja uma viagem de 10 dias ao Japão com orçamento",
  "Revê este contrato e aponta os riscos", "Transforma estes dados num gráfico", "Organiza os meus dados de vendas por mês", "Faz o esquema elétrico da garagem",
  "Qual das duas opções compensa mais a longo prazo e porquê?", "Constrói-me um calendário editorial em planilha",
  "Resolve esta equação e explica os passos", "Escreve um artigo sobre inteligência artificial",
  "Quero automatizar as faturas da empresa, como fazemos?", "Projeta a base de dados de uma clínica",
  "Faz um resumo do livro Sapiens com as ideias principais", "Pensa bem: devo aceitar esta oferta de emprego?",
  "Crie um contrato de arrendamento", "Calcula o retorno do investimento em painéis solares",
  "Explica a teoria da relatividade com exemplos", "Desenvolve um jogo da cobra",
  "Interpreta estas análises ao sangue", "Preciso de uma estratégia para o Instagram",
  "Faz a contabilidade deste mês", "Cria um dashboard das vendas", "Escreva um e-book sobre jardinagem",
  "Prepara-me para uma entrevista de emprego", "Verifica se há erros nesta fórmula do Excel",
  "Compare Lisboa e Porto para viver", "Monte uma dieta para o mês", "Desenha a planta de um apartamento T2",
  "Ajuda-me a decidir entre dois empregos", "Avalie o risco desta aplicação financeira",
  "Faz o orçamento da remodelação", "Crie um organograma da empresa",
  "Explica como funciona o imposto sobre mais-valias", "Quais os riscos de investir em cripto?",
  "Reescreve este texto de forma mais formal", "Faça um código em C para ordenar números",
  "Traduz este documento para inglês", "Elabore um questionário para clientes", "Organiza estes dados por categoria",
  "Dá-me argumentos contra e a favor da energia nuclear", "Redige uma carta de motivação",
  "Construa um modelo para prever as vendas", "Faz a planta do jardim com medidas",
  "Estuda este problema e propõe soluções", "Prepara um questionário de matemática para o meu filho",
  "Cria um logotipo em SVG", "Quero montar um servidor, por onde começo?",
  "Faça um comparativo de celulares até 300 euros", "Monta-me um cronograma de estudos",
  "Cria uma calculadora em HTML", "Preciso de um parecer sobre esta cláusula", "Escreve um conto de duas páginas",
  "Planeia a mudança de casa", "Faz as contas ao IRS e diz-me se recebo", "Programa um bot para o Telegram",
  "Mostra num gráfico a evolução do meu peso", "Analise o desempenho do time",
  "Estima quanto gasto por ano em combustível", "Refaz a planilha com as novas taxas",
  "Desenha a interface de um app", "Cria uma rotina de exercícios para emagrecer",
  "Faça um guia para aprender inglês em 6 meses", "Quero perceber porque é que as minhas vendas caíram",
  "Organiza as minhas despesas por categoria num ficheiro", "Monta um kit de resposta a clientes",
  "Escreve o regulamento do condomínio", "Preciso de um esquema para o trabalho de biologia",
  "Vê estas duas faturas e explica a diferença", "Ajude-me com a lição de física",
  "Propõe três nomes e um posicionamento para a minha marca",
  "Faz uma pesquisa sobre hipotecas e conclui qual é a melhor", "Desenvolva um plugin para WordPress",
  "Prepare um exame com 20 perguntas", "Calcula quanto preciso de poupar por mês para comprar casa em 5 anos",
  "Quero uma folha de Excel para o stock", "Analise os prós de mudar de operadora", "Cria a estrutura de um livro",
  "Ajuda-me a depurar este erro no servidor", "Faz o cruzamento destes dados", "Escreve um discurso de casamento",
  "Analisa os meus e-mails da semana", "Estuda este caso, por favor",
];

const errors = (phrases: string[], complex: boolean) =>
  phrases.filter((p) => (createRouter("anthropic/x").route("s", p) !== undefined) !== complex);

describe("escolha do modelo", () => {
  test("o dia a dia fica nos modelos gratuitos", () => assert.deepEqual(errors(EVERYDAY, false), []));
  test("o que exige raciocínio vai para o plano Pro", () => assert.deepEqual(errors(COMPLEX, true), []));

  test("o desvio diz o modelo e não tem reservas mais fracas", () => {
    assert.deepEqual(createRouter("anthropic/claude-sonnet-5-6").route("s", "Analisa isto"),
      { providerOverride: "anthropic", modelOverride: "claude-sonnet-5-6", fallbacksOverride: [] });
  });

  test("obedece quando ele escolhe", () => {
    const { route } = createRouter("a/b");
    for (const p of ["Usa o Pro: qual é a capital da Austrália?", "Muda para o Sonnet", "Responda com o modo Pro"]) assert.ok(route(p, p), p);
    for (const p of ["Analisa isto, mas usa o modelo gratuito", "Volta ao modo normal", "Usa o ChatGPT para comparar os dois"]) assert.equal(route(p, p), undefined, p);
  });

  test("a continuação de um trabalho fica no Pro, só nessa conversa", () => {
    let time = 0;
    const { route, forget } = createRouter("a/b", () => time);
    assert.ok(route("s1", "Cria uma planilha de despesas"));
    assert.ok(route("s1", "Agora muda a coluna B para euros"));
    assert.equal(route("s2", "Agora muda a coluna B para euros"), undefined);
    assert.equal(route("s1", "Que horas são?"), undefined);
    assert.ok(route("s1", "E acrescenta o mês de março"), "um desvio rápido não acaba com o trabalho");
    time += 31 * 60_000;
    assert.equal(route("s1", "E abril também"), undefined);
    assert.ok(route("s1", "Analisa o total"));
    assert.equal(route("s1", "Volta ao modo normal"), undefined);
    assert.equal(route("s1", "E abril também"), undefined);
    assert.ok(route("s1", "Analisa o total"));
    forget("s1");
    assert.equal(route("s1", "E abril também"), undefined);
  });

  test("uma pergunta sem relação com o trabalho volta ao gratuito, e não lhe dá mais tempo no Pro", () => {
    let time = 0;
    const { route } = createRouter("a/b", () => time);
    assert.ok(route("s", "Compara dois aspiradores sem fios até 200 euros"));
    for (const p of ["Quais são as notícias de hoje?", "Qual é a capital da Austrália?", "Quem escreveu Os Maias?", "Como está o tempo no Porto?", "Quem ganhou o jogo ontem?"]) assert.equal(route("s", p), undefined, p);
    for (const p of ["Qual deles é mais silencioso?", "Quais são os mais baratos?", "E a bateria?", "Quais aspiradores têm filtro?", "Quanto pesa o da Dyson?", "Qual é o melhor?", "Agora só os que aspiram pelos", "Quanto fica com entrega?", "Qual recomenda?"]) assert.ok(route("s", p), p);
    time += 6 * 60_000;
    assert.equal(route("s", "Quais são as notícias de hoje?"), undefined);
    time += 5 * 60_000;
    assert.equal(route("s", "E a bateria?"), undefined);
  });

  test("um documento acabado de enviar é uma análise, salvo se ele escolher o gratuito", () => {
    const { route } = createRouter("a/b");
    assert.ok(route("s", "Que horas são nesta foto?", true));
    assert.ok(route("s", "E quem assina?"), "as perguntas seguintes continuam no Pro");
    assert.ok(route("s", "Quando vence a fatura?"), "só o Claude leu o documento");
    assert.equal(route("t", "Usa o gratuito: o que é isto?", true), undefined);
  });

  test("um texto longo ou com código exige raciocínio", () => {
    const { route } = createRouter("a/b");
    assert.ok(route("s", "O que achas disto? " + "palavra ".repeat(200)));
    assert.ok(route("t", "Porque falha?\n```js\nx()\n```"));
  });
});

describe("perguntas que o gratuito erra e passam para o Pro, até ao limite do dia", () => {
  const all = (phrases: string[], expected: boolean) => assert.deepEqual(phrases.filter((phrase) => stumbles(phrase) !== expected), []);
  test("contas com três ou mais números, em algarismos ou por extenso", () => all([
    "Comprei quatro cadeiras a 35,50 e uma mesa a 189, com 25 euros de entrega. Quanto ficou?", "De 1250 euros, tiro 480 de renda, 96 de luz e água e 210 de comida. Quanto sobra?",
    "ganho mil e quinhentos euros desconto onze por cento e treze de irs quanto recebo", "São 240 quilômetros para lá e 240 para cá, o carro gasta 6,5 litros aos cem e a gasolina está a 1,70. Quanto gasto?", "Quanto gasto para ir e voltar, são 313 quilómetros, o carro gasta 6,2 aos cem e a gasolina está a 1,74?",
    "A conta da luz foi 68,40 em janeiro, 72,15 em fevereiro e 59,90 em março. Qual foi a média?",
  ], true));
  test("contar letras", () => all(["Quantas letras erre tem a palavra carregador?", "quantas vogais tem paralelepípedo"], true));
  test("a pessoa diz que a resposta está errada", () => all(["Está errado, faz a conta outra vez.", "Tem certeza?", "Não é isso.", "Isso não está certo.", "Você se enganou.", "Não, está errado", "Não me entendeu"], true));
  test("o que o gratuito faz bem não gasta o Pro", () => all([
    ...EVERYDAY, "Quanto é 15% de 80?", "Quanto é vinte e cinco vezes trinta e dois?", "Tenho 50 euros e gastei 17. Quanto sobra?", "Quantos dias faltam para o dia 15 de março?",
    "O filme começa às 21h15 e dura 2 horas e 20. A que horas acaba?", "Me lembra amanhã de ligar para o Rui às dez e de pagar a renda às onze.", "Não era isso.", "Não, obrigado", "",
  ], false));
  test("se ele pedir o gratuito, fica no gratuito", () => all(["Usa o gratuito: comprei 3 livros a 12 euros e 2 a 9, quanto paguei?"], false));
});
