import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { FEATURES, STEP } from "../app/voice/detector.ts";
import { toWavBase64, WavStream } from "../app/voice/sound.ts";
import { Turn, type Scene, type TurnEvent } from "../app/voice/turn.ts";
import { afterName, fixes, isBye, isEcho, isEnough, isHush, isNoise, isStopAll, Sentences } from "../app/voice/words.ts";

describe("o pedido começa pelo nome", () => {
  for (const [heard, request] of [
    ["Astro, que horas são?", "Que horas são?"],
    ["Ó astro, abre a agenda.", "Abre a agenda."],
    ["Castro. Liga para a Ana.", "Liga para a Ana."],
    ["ASTRO!", ""],
    ["Aço, que horas são?", "Que horas são?"],
    ["Ei, as tu desliga a televisão.", "Desliga a televisão."],
    ["A sua toca uma música calma.", "Toca uma música calma."],
    ["Astur, que horas são?", "Que horas são?"],
    ["Astre. Que horas são?", "Que horas são?"],
    ["Астро, que horas são?", "Que horas são?"],
    ["Astroabre o calendário.", "Abre o calendário."],
  ] as const) test(heard, () => assert.equal(afterName(heard), request));

  for (const heard of ["", "O barco deixou um rastro na água.", "Nosso outro carro.", "Vi a novela com o astro da Globo.", "O astronauta voltou.", "As plantas usam o sol.", "Eu acho que sim."]) {
    test(`ignora: ${heard}`, () => assert.equal(afterName(heard), undefined));
  }
});

test("o som que chega aos pedaços fica igual ao que chega inteiro", () => {
  const samples = Float32Array.from({ length: 2400 }, (_, i) => 0.5 * Math.sin(i / 7));
  const file = Uint8Array.from(atob(toWavBase64(samples)), (c) => c.charCodeAt(0));
  const whole = new WavStream(48_000).push(file);
  const stream = new WavStream(48_000);
  const parts: number[] = [];
  for (let at = 0, size = 1; at < file.length; at += size, size = (size * 7) % 311) parts.push(...stream.push(file.slice(at, at + size)));
  assert.ok(Math.abs(whole.length - 7200) <= 12, `${whole.length} amostras`);
  assert.equal(parts.length, whole.length);
  whole.forEach((s, i) => assert.ok(Math.abs(s - parts[i]!) < 1e-4 && Math.abs(s - 0.5 * Math.sin((1 + i / 3) / 7)) < 2e-3, `amostra ${i}`));
});

test("o eco do ASTRO a dizer o próprio nome não é um chamamento", () => {
  const said = "Boa tarde. Eu sou o ASTRO, o seu assistente.";
  for (const heard of ["Astro, o seu assistente.", "O Astro, o seu assentinho.", "Astro.", "Astru"]) assert.ok(isEcho(heard, said), heard);
  for (const heard of ["Astro, para.", "Astro, que horas são?"]) assert.ok(!isEcho(heard, said), heard);
  assert.ok(!isEcho("Astro.", "Hoje deve chover em Lisboa."), "não o disse agora");
});

test("pedidos para se calar não vão ao modelo, os outros vão", () => {
  for (const request of ["Para.", "Chega!", "Silêncio", "Deixa pra lá.", "Espera aí!", "Para de falar."]) assert.ok(isHush(request), request);
  for (const request of ["Para que serve isto?", "Pare o cronômetro da cozinha", "Espera o Rui chegar e me avisa", ""]) assert.ok(!isHush(request), request);
});

test("com ele calado, \"para\" acaba a conversa, e \"espera\" não", () => {
  for (const request of ["Para.", "Chega!", "Já chega.", "Pode parar."]) assert.ok(isEnough(request), request);
  for (const request of ["Espera.", "Um momento.", "Calma", "Para que serve isto?", ""]) assert.ok(!isEnough(request), request);
});

test("a paragem de emergência reconhece-se falada e escrita, e não se confunde com outros pedidos", () => {
  for (const request of ["Para tudo!", "Pára tudo.", "Pare tudo agora", "ASTRO, para tudo", "Paratudo", "Parada de emergência", "Puxa o freio de emergência", "Pode parar tudo, por favor."]) assert.ok(isStopAll(request), request);
  for (const request of ["Para.", "Desliga tudo", "Para tudo isso eu preciso de quanto?", "Quanto custa para tudo?", "O que é uma parada de emergência?", "Prepara tudo para amanhã", ""]) assert.ok(!isStopAll(request), request);
});

test("uma despedida acaba a conversa, um pedido que a tenha não", () => {
  for (const bye of ["Tchau!", "Obrigado, é só isso.", "Valeu, ASTRO, até logo.", "Era só isso por hoje.", "Pode parar de ouvir.", "Encerra a conversa.", "Tchau, boa noite.", "É tudo, obrigada."]) assert.ok(isBye(bye), bye);
  for (const request of ["Boa noite.", "Escreve um e-mail a dizer obrigado.", "Obrigado. E amanhã, chove?", "Até amanhã eu preciso do relatório.", "É tudo verdade?", "", "Ok."]) assert.ok(!isBye(request), request);
});

test("numa conversa, um som que não é palavra não é um pedido", () => {
  for (const heard of ["", "Hum.", "Ah...", "É, ahn"]) assert.ok(isNoise(heard), heard);
  for (const heard of ["Sim.", "Não.", "E amanhã?", "Ok"]) assert.ok(!isNoise(heard), heard);
});

describe("frases de uma resposta a chegar", () => {
  const stream = (text: string) => {
    const sentences = new Sentences();
    const out: string[] = [];
    for (let i = 1; i <= text.length; i++) out.push(...sentences.push(text.slice(0, i)));
    return [...out, ...sentences.end()];
  };
  test("saem uma a uma e completas", () => {
    assert.deepEqual(stream("Amanhã vai chover em Lisboa. Leve um guarda-chuva grande, por via das dúvidas."),
      ["Amanhã vai chover em Lisboa.", "Leve um guarda-chuva grande, por via das dúvidas."]);
  });
  test("um passo curto não se perde quando a resposta recomeça, nem se repete", () => {
    const sentences = new Sentences();
    assert.deepEqual([...sentences.push("Vou acender."), ...sentences.push("Acesa."), ...sentences.end()], ["Vou acender.", "Acesa."]);
    assert.deepEqual([...sentences.push("\nAcesa. "), ...sentences.push("Acesa."), ...sentences.end()], ["Acesa."]);
  });
  test("se a resposta para no fim de uma frase, ela sai logo, uma só vez", () => {
    const sentences = new Sentences();
    assert.deepEqual([...sentences.push("Vou ver a previsão"), ...sentences.pause()], []);
    assert.deepEqual([...sentences.push("Vou ver a previsão."), ...sentences.pause(), ...sentences.pause()], ["Vou ver a previsão."]);
    assert.deepEqual([...sentences.push("Amanhã chove. Custa 3."), ...sentences.pause()], []);
    assert.deepEqual([...sentences.push("Amanhã chove. Custa 3.50."), ...sentences.end()], ["Amanhã chove. Custa 3.50."]);
  });
  test("o fim traz todos os passos juntos, ou só o último, e nada se repete", () => {
    for (const [end, rest] of [
      ["Vou ver a previsão.\n\nAmanhã vai chover em Lisboa. Leve guarda-chuva.", ["Leve guarda-chuva."]], ["Amanhã vai chover em Lisboa. Leve guarda-chuva.", ["Leve guarda-chuva."]],
      ["Outra coisa.", ["Leve", "Outra coisa."]],
    ] as const) {
      const sentences = new Sentences();
      assert.deepEqual([...sentences.push("Vou ver a previsão."), ...sentences.push("")], ["Vou ver a previsão."]);
      assert.deepEqual(sentences.push("Amanhã vai chover em Lisboa. Leve"), ["Amanhã vai chover em Lisboa."]);
      assert.deepEqual(sentences.finish(end), rest, end);
    }
    const said = new Sentences();
    assert.deepEqual([...said.push("Vou ver."), ...said.push(""), ...said.push("Chove."), ...said.push(""), ...said.finish("Vou ver.\n\nChove.")], ["Vou ver.", "Chove."]);
    assert.deepEqual(new Sentences().finish("São 14h."), ["São 14h."]);
  });
  test("uma resposta curta não se parte quando o texto se limpa a meio", () => {
    const short = new Sentences();
    assert.deepEqual([...short.push("Fica"), ...short.push(""), ...short.finish("Fica o lembrete.")], ["Fica o lembrete."]);
    // O que ficou por acabar antes de uma ferramenta é só o anúncio dela.
    const steps = new Sentences();
    assert.deepEqual([...steps.push("Vou procurar"), ...steps.push(""), ...steps.finish("Encontrei três.")], ["Encontrei três."]);
  });
  test("números, horas e abreviaturas não as partem", () => {
    const text = "A consulta com o Dr. Silva custa 1.250,00 reais e começa às 15.30 em ponto.";
    assert.deepEqual(stream(text), [text]);
  });
  test("as muito curtas juntam-se à seguinte", () => {
    assert.deepEqual(stream("Claro. Já marquei a reunião para sexta."), ["Claro. Já marquei a reunião para sexta."]);
  });
  test("tabelas não se leem e o código segue inteiro", () => {
    assert.deepEqual(stream("Aqui está a comparação que pediu.\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```js\na. b\nc. d\n```\n"),
      ["Aqui está a comparação que pediu.", "```js\na. b\nc. d\n```"]);
  });
  test("um passo novo não perde o fim do anterior", () => {
    const sentences = new Sentences();
    assert.deepEqual(sentences.push("Vou procurar"), []);
    assert.deepEqual(sentences.push("Encontrei três restaurantes perto de você. Q"), ["Vou procurar", "Encontrei três restaurantes perto de você."]);
  });
});

describe("a vez de falar", () => {
  const step = new Float32Array(STEP);
  const run = (turn: Turn, count: number, wake: number, voice: number, scene: Scene = undefined, all = false): TurnEvent[] =>
    Array.from({ length: count }, () => turn.hear(step, { wake, voice, features: new Float32Array(FEATURES) }, scene)).flatMap((e) => e && (all || e.kind !== "lull") ? [e] : []);

  test("ouve depois da palavra e acaba com o silêncio", () => {
    const turn = new Turn(0.3, 0.6);
    assert.deepEqual(run(turn, 50, 0, 1), []);
    assert.deepEqual(run(turn, 1, 0.9, 1), [], "um só passo não chega");
    assert.deepEqual(run(turn, 1, 0.9, 1), [{ kind: "woke", named: true, sure: true }]);
    assert.deepEqual(run(turn, 25, 0, 1), []);
    const [said] = run(turn, 20, 0, 0);
    assert.ok(said?.kind === "said" && said.named);
    assert.equal(said.audio.length, (25 + 25 + 20) * STEP, "leva dois segundos de antes");
    assert.equal(turn.listening, false);
  });
  test("transcreve em cada pausa, e o que se disse antes dela só se guarda se já for comprido", () => {
    const turn = new Turn(0.3, 0.6);
    turn.begin();
    run(turn, 10, 0, 1);
    const [short, ...more] = run(turn, 3, 0, 0, undefined, true);
    assert.ok(short?.kind === "lull" && short.part === 0 && more.length === 0);
    assert.deepEqual(run(turn, 25, 0, 1, undefined, true), [{ kind: "resumed", kept: false }]);
    const [long] = run(turn, 3, 0, 0, undefined, true);
    assert.ok(long?.kind === "lull" && long.part === 0);
    assert.equal(long.audio.length, (10 + 3 + 25 + 2) * STEP, "a segunda substitui a primeira");
    assert.deepEqual(run(turn, 5, 0, 1, undefined, true), [{ kind: "resumed", kept: true }]);
    const [rest, said] = run(turn, 20, 0, 0, undefined, true);
    assert.ok(rest?.kind === "lull" && rest.part === 1);
    assert.equal(rest.audio.length, (1 + 1 + 5 + 2) * STEP, "começa na pausa, com um passo de folga");
    assert.ok(said?.kind === "said" && said.last === rest.audio);
  });
  test("acaba com o silêncio que o sentido pede, ou logo que ele se saiba", () => {
    for (const [seconds, known, wait] of [[0.4, 2, 5], [0.4, 8, 9], [1.6, 3, 20], [0.8, 3, 10]] as const) {
      const turn = new Turn(0.3, 0.6);
      turn.begin();
      run(turn, 10, 0, 1);
      const [lull] = run(turn, 2, 0, 0, undefined, true);
      assert.ok(lull?.kind === "lull");
      run(turn, known - 2, 0, 0);
      turn.judge(lull.audio, seconds);
      let steps = known;
      while (!run(turn, 1, 0, 0).length) steps++;
      assert.equal(steps + 1, wait, `${seconds} s, sabido ao passo ${known}`);
    }
  });
  test("o que se percebeu de uma pausa já não conta quando a pessoa continua", () => {
    const turn = new Turn(0.3, 0.6);
    turn.begin();
    run(turn, 10, 0, 1);
    const [lull] = run(turn, 2, 0, 0, undefined, true);
    assert.ok(lull?.kind === "lull");
    run(turn, 3, 0, 1);
    turn.judge(lull.audio, 0.4);
    assert.deepEqual(run(turn, 10, 0, 0), []);
  });
  test("na dúvida grava, mas diz que não tem a certeza", () => {
    const turn = new Turn(0.3, 0.6);
    run(turn, 1, 0.9, 1);
    assert.deepEqual(run(turn, 1, 0.4, 1), [{ kind: "woke", named: true, sure: false }]);
    assert.deepEqual(run(turn, 3, 0.8, 1), [{ kind: "woke", named: true, sure: true }], "avisa uma vez, quando passa a ter");
  });
  test("na dúvida, se a pessoa só disse o nome, pede confirmação e depois espera pelo pedido", () => {
    const turn = new Turn(0.3, 0.6);
    run(turn, 2, 0.4, 1);
    const [asked, ...more] = run(turn, 8, 0, 0, undefined, true);
    assert.ok(asked?.kind === "named" && more.length === 0);
    assert.equal(turn.confirm(new Float32Array(1)), undefined, "outra gravação não a confirma");
    run(turn, 50, 0, 0);
    assert.deepEqual(turn.confirm(asked.audio), { kind: "woke", named: true, sure: true });
    assert.equal(turn.confirm(asked.audio), undefined, "só uma vez");
    assert.deepEqual(run(turn, 60, 0, 0), [], "o tempo para o pedido recomeça");
    assert.ok(turn.listening);
  });
  test("se o pedido já vinha com o nome, acaba logo que a pessoa se cala", () => {
    const turn = new Turn(0.3, 0.6);
    run(turn, 3, 0, 1, "speaking");
    run(turn, 2, 0.4, 1, "speaking");
    const asked = run(turn, 9, 0, 0, "speaking").find(({ kind }) => kind === "named");
    assert.ok(asked?.kind === "named");
    turn.confirm(asked.audio, true);
    const said = run(turn, 12, 0, 0).at(-1);
    assert.ok(said?.kind === "said" && said.complete);
  });
  test("se continua a falar depois de confirmado o nome, o pedido é a gravação inteira", () => {
    const turn = new Turn(0.3, 0.6);
    run(turn, 3, 0, 1, "speaking");
    run(turn, 2, 0.4, 1, "speaking");
    const asked = run(turn, 9, 0, 1, "speaking").find(({ kind }) => kind === "named");
    assert.ok(asked?.kind === "named");
    turn.confirm(asked.audio, true);
    run(turn, 8, 0, 1);
    const said = run(turn, 12, 0, 0).at(-1);
    assert.ok(said?.kind === "said" && !said.complete);
  });
  test("com quase certeza também pergunta o que se ouviu, e um ruído deita-se fora", () => {
    for (const [words, dropped] of [[0, true], [4, false]] as const) {
      const turn = new Turn(0.3, 0.6);
      run(turn, 2, 0.9, 1);
      const [asked, ...more] = run(turn, 8, 0, 0, undefined, true);
      assert.ok(asked?.kind === "named" && more.length === 0);
      assert.equal(turn.drop(new Float32Array(1)), false, "outra gravação não a deita fora");
      run(turn, words, 0, 1);
      assert.equal(turn.drop(asked.audio), dropped);
      assert.equal(turn.listening, !dropped, "quem entretanto começou a falar é ouvido");
    }
  });
  test("se a pessoa seguiu logo com o pedido, não pede confirmação", () => {
    for (const wake of [0.9, 0.4]) {
      const turn = new Turn(0.3, 0.6);
      run(turn, 2, wake, 1);
      run(turn, 10, 0, 1);
      assert.ok(run(turn, 8, 0, 0, undefined, true).every((event) => event.kind !== "named"));
    }
  });
  test("deixa de fora a conversa que acabou antes da palavra", () => {
    const turn = new Turn(0.3, 0.6);
    run(turn, 15, 0, 1);
    run(turn, 3, 0, 0);
    run(turn, 6, 0, 1);
    run(turn, 2, 1, 1);
    run(turn, 10, 0, 1);
    const [said] = run(turn, 20, 0, 0);
    assert.ok(said?.kind === "said");
    assert.equal(said.audio.length, (2 + 8 + 30) * STEP);
  });
  test("espera se a pessoa fizer uma pausa depois do nome", () => {
    const turn = new Turn(0.3, 0.6);
    run(turn, 2, 1, 1);
    assert.deepEqual(run(turn, 40, 0, 0).map(({ kind }) => kind), ["named"], "só pergunta o que se ouviu");
    run(turn, 10, 0, 1);
    assert.equal(run(turn, 20, 0, 0)[0]?.kind, "said");
  });
  test("desiste se ninguém disser nada, e nunca grava sem fim", () => {
    const turn = new Turn(0.3, 0.6);
    run(turn, 2, 1, 0);
    assert.deepEqual(run(turn, 75, 0, 0).map(({ kind }) => kind), ["named", "said"]);
    run(turn, 2, 1, 1);
    assert.equal(run(turn, 375, 0, 1).length, 1);
  });
  test("pode começar sem a palavra, se já foi dita noutro sítio", () => {
    const turn = new Turn(0.3, 0.6);
    assert.deepEqual(turn.begin(), { kind: "woke", named: false, sure: true });
    run(turn, 10, 0, 1);
    const [said] = run(turn, 20, 0, 0);
    assert.ok(said?.kind === "said" && !said.named);
  });
  test("numa conversa aberta não é preciso o nome, e uma tosse não chega", () => {
    const turn = new Turn(0.3, 0.6);
    assert.deepEqual(run(turn, 10, 0, 1), [], "sem conversa, só com o nome");
    assert.deepEqual(run(turn, 3, 0, 1, "open"), []);
    run(turn, 1, 0, 0, "open");
    assert.deepEqual(run(turn, 5, 0, 1, "open"), [{ kind: "woke", named: false, sure: true }]);
  });
  test("enquanto o ASTRO fala, nenhum som é certo antes da transcrição", () => {
    const turn = new Turn(0.3, 0.6);
    assert.deepEqual(run(turn, 50, 0, 1, "speaking"), [], "a voz de alguém não o interrompe");
    assert.deepEqual(run(turn, 2, 0.9, 1, "speaking"), [{ kind: "woke", named: true, sure: false }]);
    const [first, second, ...more] = run(turn, 8, 0, 0, "speaking", true);
    assert.ok(first?.kind === "named" && second?.kind === "named" && !more.length, "pergunta duas vezes");
    assert.equal(turn.dismiss(first.audio), false, "falta a outra resposta");
    assert.ok(turn.listening);
    assert.equal(turn.dismiss(second.audio), true);
    assert.equal(turn.listening, false, "não era o nome");
  });
  test("o nome por cima da fala ouve-se logo, e um estrondo sem voz não conta", () => {
    const turn = new Turn(0.3, 0.6);
    run(turn, 10, 1, 0, "speaking");
    assert.equal(turn.listening, false, "sem voz não há nome");
    run(turn, 1, 0, 0, "speaking");
    run(turn, 3, 0, 1, "speaking");
    run(turn, 2, 0.97, 1, "speaking");
    assert.equal(turn.calling, 0.97);
    const asked = run(turn, 5, 0.97, 1, "speaking");
    assert.equal(asked.length, 2);
    for (const event of asked) if (event.kind === "named") turn.dismiss(event.audio);
    assert.equal(turn.calling, 0);
    run(turn, 3, 0.97, 1, "speaking");
    assert.equal(turn.calling, 0, "o mesmo som não volta a enganá-lo");
    run(turn, 12, 0, 1, "speaking");
    run(turn, 2, 0.9, 1, "speaking");
    assert.equal(turn.calling, 0.9);
  });
  test("por cima da fala pergunta também quando mal ouviu o nome, mas não se cala nem aceita palavras parecidas", () => {
    const turn = new Turn(0.3, 0.6);
    run(turn, 3, 0, 1, "speaking");
    assert.deepEqual(run(turn, 2, 0.05, 1), [], "com ele calado, não chega");
    assert.deepEqual(run(turn, 2, 0.05, 1, "speaking"), [{ kind: "woke", named: true, sure: false }]);
    assert.ok(turn.calling < 0.3);
    const [first, second] = run(turn, 5, 0, 1, "speaking");
    assert.ok(first?.kind === "named" && first.faint && second?.kind === "named" && second.faint);
    turn.dismiss(first.audio);
    turn.dismiss(second.audio);
    run(turn, 10, 0, 1, "speaking");
    // O nome bem dito a seguir recomeça a gravação, sem esperar que a de há pouco acabe.
    run(turn, 2, 0.4, 1, "speaking");
    const again = run(turn, 3, 0, 1, "speaking").find(({ kind }) => kind === "named");
    assert.ok(again?.kind === "named" && !again.faint);
  });
  test("a segunda pergunta não estraga a resposta à primeira", () => {
    const turn = new Turn(0.3, 0.6);
    run(turn, 3, 0, 1, "speaking");
    run(turn, 2, 0.9, 1, "speaking");
    const [first, second] = run(turn, 5, 0, 1, "speaking");
    assert.ok(first?.kind === "named" && second?.kind === "named");
    assert.deepEqual(turn.confirm(first.audio), { kind: "woke", named: true, sure: true });
    assert.equal(turn.dismiss(second.audio), false);
    assert.ok(turn.sure);
  });
  test("o nome dito a meio de um engano fica no princípio da gravação", () => {
    const turn = new Turn(0.3, 0.6);
    run(turn, 2, 0.4, 1, "speaking");
    run(turn, 40, 0, 1, "speaking");
    run(turn, 2, 0.9, 1, "speaking");
    run(turn, 10, 0, 1, "speaking");
    const [said] = run(turn, 10, 0, 0, "speaking");
    assert.ok(said?.kind === "said" && said.named);
    assert.ok(said.audio.length <= 33 * STEP, `${said.audio.length / STEP} passos`);
  });
  test("por cima da fala, pergunta logo se foi o nome, mesmo sem haver silêncio", () => {
    const turn = new Turn(0.3, 0.6);
    run(turn, 30, 0, 1, "speaking");
    run(turn, 2, 0.4, 1, "speaking");
    const [asked] = run(turn, 2, 0, 1, "speaking");
    assert.ok(asked?.kind === "named");
    assert.ok(asked.audio.length <= 17 * STEP, "sem o que o ASTRO disse antes");
    assert.deepEqual(turn.confirm(asked.audio), { kind: "woke", named: true, sure: true });
  });
  test("por cima da fala, um engano não fica a gravar muito tempo", () => {
    const turn = new Turn(0.3, 0.6);
    run(turn, 3, 0, 1, "speaking");
    run(turn, 2, 0.4, 1, "speaking");
    const events = run(turn, 60, 0, 1, "speaking");
    assert.equal(events.at(-1)?.kind, "said");
    assert.equal(turn.listening, false);
  });
});

test("distingue uma correção de outra pergunta, enquanto o Claude ainda responde", () => {
  for (const said of ["Só até 200 euros.", "Não, em libras.", "Aliás, só os brancos", "Quer dizer, para dois.", "Sem fio.", "Também com seguro."]) assert.ok(fixes(said), said);
  for (const said of ["Que horas são?", "E amanhã, vai chover?", "Só mais uma coisa, que horas são?", "Não esqueça de me lembrar do pão", "Com quem é a reunião?", "Apaga a luz."]) assert.ok(!fixes(said), said);
});
