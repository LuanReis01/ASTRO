import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import { mend } from "./mend.ts";
import { failedResult, honest, outcome, worked } from "./outcome.ts";

type Wrap = NonNullable<Parameters<OpenClawPluginApi["registerProvider"]>[0]["wrapStreamFn"]>;
export type StreamFn = NonNullable<Parameters<Wrap>[0]["streamFn"]>;
type Stream = Awaited<ReturnType<StreamFn>>;
type Event = Stream extends AsyncIterable<infer E> ? E : never;
type Answer = Extract<Event, { type: "done" }>["message"];
type Context = Parameters<StreamFn>[1];
type Options = Parameters<StreamFn>[2];

/** Sem uma primeira frase, ou uma ferramenta, neste tempo, faz-se o mesmo pedido outra vez e fica-se com o que lá chegar primeiro. */
export const SLOW_MS = 3_000;
/** Quantas vezes se lhe pede que faça o que prometeu. */
const MOST_RETRIES = 2;
export const NUDGE = "[Sistema, não é a pessoa] Você disse que ia fazer isso e parou, e a pessoa ficou à espera. Use agora a ferramenta certa, sem anunciar. Não diga que vai fazer.";
/** O modelo só mandou marcas internas. O que já fez não é para repetir. */
export const NUDGE_EMPTY = "[Sistema, não é a pessoa] A sua resposta chegou vazia. Responda agora à pessoa, em poucas palavras. Se já usou uma ferramenta, não a use outra vez: diga o resultado.";
export const NO_WORDS = "Fiquei sem palavras agora. Pergunte de novo, por favor.";
/** Quantas ferramentas podem falhar de seguida antes de responder com o que há. */
const MOST_FAILURES = 3;
export const NUDGE_STUCK = "[Sistema, não é a pessoa] As ferramentas falharam várias vezes seguidas e não vale a pena insistir. Diga agora à pessoa, numa ou duas frases, o que conseguiu e o que não deu, sem inventar nada e sem prometer que vai tentar outra vez.";
export const NUDGE_INTENT = "[Sistema, não é a pessoa] Se isso precisa de uma ferramenta, use-a agora, sem anunciar. Se não precisa, responda já à pessoa.";
/** Escreveu o e-mail na conversa em vez de o enviar: a pessoa nunca via o pedido de autorização. */
export const NUDGE_MAIL = "[Sistema, não é a pessoa] Você escreveu o e-mail na conversa, e assim ele não sai. Se a pessoa pediu para enviar, chame agora astro_mail_send com esse texto, sem anunciar: ela vê tudo e autoriza antes de sair. Se só pediu um rascunho, ou falta saber o endereço, responda outra vez.";
const MAIL = "astro_mail_send";
/** Respondeu com um cumprimento a quem lhe contou uma coisa: "Eu moro em Braga" recebia "Olá! Como posso ajudar?". */
export const nudgeGreeted = (said: string) => `[Sistema, não é a pessoa] A pessoa não cumprimentou: disse ${JSON.stringify(said)}. Responda a isso. Se é um fato sobre ela, guarde-o agora com a ferramenta certa, sem anunciar, e depois diga em poucas palavras o que guardou. Se disse onde mora, é astro_weather com place e home true.`;
/** Disse que guardou e não guardou: no dia seguinte já não sabe de nada. */
export const NUDGE_SAVE = "[Sistema, não é a pessoa] Você disse que guardou, e não guardou nada. Se ela disse um fato ou uma preferência que ainda vai importar, guarde agora com astro_memory_save, sem anunciar. Se já estava guardado, ou se não há nada para guardar, responda outra vez sem dizer que guardou.";
const SAVE = "astro_memory_save";
/** Disse que fez uma coisa, e nem agora nem antes usou a ferramenta que a faz: "Sincronizei os aparelhos". */
export const NUDGE_CLAIM = "[Sistema, não é a pessoa] Você disse que fez uma coisa, e nenhuma ferramenta a fez. Se é para fazer, chame agora a ferramenta certa, sem anunciar. Se não é, responda outra vez, sem dizer que fez.";
/** Escreveu a chamada em vez de a fazer. */
export const NUDGE_TYPED = "[Sistema, não é a pessoa] Você escreveu a chamada da ferramenta como texto, e assim ela não corre. Chame agora a ferramenta a sério, sem escrever mais nada.";
export const NOT_DONE = "Isso ainda não ficou feito. Peça de novo, por favor.";
/** A pessoa já ouviu a resposta: o que vier agora ouve-se a seguir. */
const HEARD = " A pessoa já ouviu o que você disse: não o repita.";
interface Undone { readonly tool: string; readonly refused: boolean; readonly unsure: boolean }
const namesOf = (failed: readonly Undone[]) => [...new Set(failed.map(({ tool }) => tool))].join(", ");
export const nudgeUndone = (failed: readonly Undone[]) => {
  const [lost, undone] = [failed.filter(({ unsure }) => unsure), failed.filter(({ unsure }) => !unsure)];
  return ["[Sistema, não é a pessoa]",
    undone.length && `Isto falhou e NÃO ficou feito: ${namesOf(undone)}. Se foi só um erro nos dados, corrija e chame outra vez. Se foi recusado, negado ou ninguém respondeu, não repita: diga à pessoa, numa ou duas frases, que não ficou feito e porquê. Não diga que vai lembrar, avisar ou fazer, nem que está marcado. Fale como no Brasil e trate-a por senhor.`,
    lost.length && `Não se sabe se isto ficou feito, porque a confirmação não chegou: ${namesOf(lost)}. Não repita a chamada. Diga à pessoa que não teve a confirmação, e onde ela pode ver se ficou.`,
  ].filter(Boolean).join(" ");
};
/** O que a pessoa ouve quando o modelo insiste em dar por feito o que falhou. */
export const undoneText = (done: boolean, failed: readonly Undone[]) => failed.every(({ unsure }) => unsure)
  ? "Não tive a confirmação de que isso ficou feito. Confira antes de pedir de novo."
  : `${done ? "Nem tudo ficou feito: uma parte falhou." : "Isso não ficou feito."} ${failed.some(({ refused }) => refused) ? "Se faltou a sua autorização, o pedido está na página, em Segurança." : failed.some(({ unsure }) => unsure) ? "Confira o que ficou antes de pedir de novo." : "Houve um erro. Peça de novo daqui a pouco."}`;
export const GAVE_UP = "Não consegui fazer isso agora. Peça de novo daqui a pouco.";

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
const START = "(?:(?:certo|claro|ok|okay|esta bem|tudo bem|tudo certo|pode deixar|entendi(?:do)?|perfeito|combinado|com certeza|sim|beleza|bom|olha|pronto|de nada|disponha|(?:peco |me )?desculp(?:as?|e)|perdao|compreendo|obrigad[oa])(?:,? senhor)?[,.!:; ]+)*(?:[a-z]+, )?";
/** Procurar ou consultar, ou pedir para esperar. "Vou lembrar você às nove" não é disto. */
const LOOK = "(?:pesquis|procur|busc|verific|consult|chec|confer|confir|olhad|investig|levant|reun|averigu|analis|abrir|acess|ver(?![a-z])|dar uma|tentar(?: de novo| outra vez| novamente|(?=[.!…]|$)))";
const PROMISE = new RegExp(`^${START}(?:(?:ja |entao |agora )?(?:vou|irei|deixa|deixe|deixa-me|permita)\\b[^.!?…:]{0,40}?\\b${LOOK}|(?:ja )?(?:estou|to)(?: ja)? (?:vendo|pesquisando|procurando|buscando|verificando|consultando|checando|tentando)|(?:so )?(?:um|uns) (?:momento|momentinho|instante|instantinho|segundo|segundinho|minutinho)s?(?=$|[,.!…]| (?:por favor|so|que))|aguarde|espere? (?:ai|um))`);
/** Promete mudar alguma coisa. Só é uma promessa vazia se nesta resposta ainda não usou nenhuma ferramenta. */
const CHANGE = new RegExp(`^${START}(?:ja |entao |agora )?(?:vou|irei)\\b[^.!?…:]{0,20}?\\b(?:lembr|avis|registr|registar|anot|guard|salv|segu|acompanh|adicion|acrescent|configur|ativ|deslig|lig|acend|apag|marc|agend|cri|envi|mand|abr|fech)`);
/** Qualquer outra coisa que diz que vai fazer, menos o que se faz só com palavras. Pode enganar-se: só se pede uma vez. */
const INTENT = new RegExp(`^${START}(?:ja |entao |agora )?(?:vou|irei) (?:(?:te|lhe|ja|agora|entao|tambem) )*(?!(?:precisar|ser|estar|ficar|ter|adorar|gostar|explicar|contar|dizer|resumir|responder|falar|dar|tentar|ajudar|continuar|poder|querer|sentir|deixar|esperar|aguardar|comecar|repetir|parar|torcer)\\b)[a-z]{2,}(?:ar|er|ir|or)\\b`);
/** Ainda pode vir a ser uma promessa: não se mostra já. */
const OPENING = new RegExp(`^${START}(?:ja |entao |agora )?(?:vou|irei|deixa|deixe|deixa-me|permita|estou|to|so|um|uns|aguarde|espere?)?(?:\\s|$)`);
const LONGEST = 220;
/** Um agente demora mais de um minuto: a frase que o anuncia ouve-se. */
const SLOW_TOOL = /^astro_agent_/;

/** Traz números depois da promessa: já é uma resposta. Os da promessa são do pedido ("até 200 euros"). */
const informs = (text: string) => /\d/.test(text.split(/(?<=[.!?…:\n])/).slice(1).join(" ").replace(/\d+ (?:minuto|segundo)/g, ""));
const short = (text: string) => text.length <= LONGEST && !/https?:|\?\s*$/.test(text);
/** O texto só promete que vai fazer alguma coisa, sem dizer nada. */
export const promises = (text: string, acted = true) => short(text)
  && (PROMISE.test(plain(text)) && !informs(text) || !acted && CHANGE.test(plain(text)));
/** Parece que só promete, mas pode ser conversa. */
export const intends = (text: string) => short(text) && INTENT.test(plain(text)) && !/:/.test(text) && !informs(text);

const WROTE = `^${START}(?:ja )?(?:escrevi|preparei|redigi|aqui (?:esta|vai)|segue|(?:o |um )?(?:rascunho|e-?mail))\\b`;
const DRAFT = new RegExp(`${WROTE}[^.!?\\n]{0,40}?\\b(?:e-?mail|rascunho)|${WROTE}(?=[^]*\\bassunto\\W*:)|^\\W*(?:para|assunto)\\W*:`);
/** Mostra um e-mail por enviar. */
export const drafts = (text: string) => DRAFT.test(plain(text));
/** Ainda pode vir a ser um e-mail por enviar: não se mostra já. */
const drafting = (text: string) => drafts(text) || new RegExp(WROTE).test(plain(text)) && text.length < 60 && !/[.!?]\s/.test(text);

const KEPT = "(?:guardei|anotei|gravei|registrei|registei|memorizei|salvei)";
const SAVED = new RegExp(`(?:^|[.!,:;] *)(?:ja )?${KEPT}\\b|^(?:anotado|guardado|registrado|gravado)\\b`);
/** Diz que guardou alguma coisa. */
export const saved = (text: string) => SAVED.test(plain(text));

const AGAIN = `(?:^|[.!?\\n] *)${START.slice(0, -"(?:[a-z]+, )?".length)}(?:(?:e|mas|eu|ja|tambem|agora) )*`;
/** Uma ordem, e não a pergunta "já enviou?". */
const orderOf = (stems: string) => new RegExp(`\\b(?:${stems})(?![a-z]*(?:ou|aste|este|ei|ado|ada)\\b)(?![^.!]*\\?)`);
const SAVE_ORDER = orderOf("guard|anot|grav|regist|memoriz|salv|lembr");
/** O texto que escreve para a pessoa pode dizer "enviei": não é ele que o diz. */
const WRITES = /\b(?:escrev|redi[gj]|traduz|rascunh|texto|historia|poema|finge|frase)/;
/** Foi feito sem o modelo, e o histórico não o mostra. */
const ELSEWHERE = /Você já respondeu, antes desta mensagem|tinham ficado por autorizar/;
/** O que diz que fez, que ferramentas o fazem, e como a pessoa o pediria. */
const DEEDS = ([
  ["sincronizei", /^astro_home_sync/, "sincroni"],
  ["(?:enviei|mandei|encaminhei)", /^astro_(?:mail_send|home_|improvements|pc|agent_|long|undo)/, "envi|mand|encaminh"],
  ["(?:des|re)?marquei|agendei", /^(?:cron|astro_(?:calendar_|agenda_|tasks|projects|network|undo))/, "marc|marqu|agend"],
  ["(?:acendi|apaguei|liguei|desliguei)", /^(?:cron|astro_(?!mail_send|home_sync))/, "acend|apag|lig|deslig"],
] as const).map(([verb, tools, order]) => ({ said: new RegExp(`${AGAIN}(?:${verb})\\b`), tools, order: orderOf(order) }));
/** O que se faz em segundo plano, ou sozinho mais tarde: "vou procurar" pode ser verdade. */
const LATER_TOOLS = /^astro_(?:long|agent_|watch|mail_watch|improvements|agenda_|news)/;
const LATER = /\b(?:se|quando|caso|assim que|enquanto|amanha|depois|mais tarde|segundo plano|aviso|avisar)\b/;
/** Uma ferramenta disse que o trabalho segue em segundo plano (packages/openclaw-agents/src/errands.ts): "vou pesquisar" é verdade. */
const underway = (turn: Context["messages"]) => turn.some((message) => message.role === "toolResult" && /\\?"in_background\\?":true/.test(JSON.stringify(message.content)));
/** A última frase promete ir procurar, e a resposta acaba aí. */
export const trails = (text: string) => {
  const last = plain(text).split(/(?<=[.!?…])\s+/).at(-1) ?? "";
  return last.length <= LONGEST && !/\?\W*$/.test(last) && PROMISE.test(last) && !LATER.test(last);
};

const HELLO = "(?:ola|oi|ei|bom dia|boa tarde|boa noite|tudo bem|tudo bom|e ai|obrigad[oa]|valeu)";
const OFFER = new RegExp(`^${HELLO}\\b[^.!?]{0,20}[.!,]* *(?:como|em que|no que|o que)(?: e que)?(?: eu)? (?:posso|quer|precisa)\\b[^.!?]{0,50}\\?\\W*$`);
/** Só cumprimenta e se oferece para ajudar. */
export const greets = (text: string) => OFFER.test(plain(text));
const greeting = (text: string) => greets(text) || text.length < 80 && new RegExp(`^${HELLO}\\b[^?]*$`).test(plain(text));
/** As palavras da pessoa nesta volta, sem o que o OpenClaw lhes junta. */
function spoken(messages: Context["messages"]): string {
  const texts = messages.slice(messages.findLastIndex(({ role }) => role !== "user") + 1)
    .map(({ content }) => typeof content === "string" ? content : (content as ReadonlyArray<{ text?: string }>).map((part) => part.text ?? "").join("\n"))
    .filter((text) => !text.trimStart().startsWith("OpenClaw runtime context:"));
  return texts.at(-1)?.trim().split(/\n\s*\n/).filter((part) => !part.startsWith("Runtime: ")).at(-1)?.trim() ?? "";
}

/** Com este princípio ainda não se sabe se é uma promessa. */
function undecided(text: string, acted: boolean): boolean {
  const said = plain(text);
  if (said.length < 6) return true;
  if (PROMISE.test(said) || !acted && (CHANGE.test(said) || INTENT.test(said))) return text.length <= LONGEST;
  const opening = OPENING.exec(said)?.[0].trim();
  return opening !== undefined && opening !== "" && said.length - opening.length < 48 && !/[.!?…]\s/.test(said.slice(opening.length));
}

const textOf = (answer: Answer) => answer.content.map((part) => part.type === "text" ? part.text : "").join("").trim();
const calls = (answer: Answer) => answer.content.some((part) => part.type === "toolCall");
/** Só trazia marcas internas, que já se tiraram, ou pontuação: um "..." não responde a nada, e a voz calava-se. */
const hollow = (answer: Answer) => !calls(answer) && answer.content.some((part) => part.type === "text") && !/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(textOf(answer));
/** A mesma resposta sem o que veio antes das ferramentas. */
const bare = (answer: Answer): Answer => ({ ...answer, content: answer.content.filter((part) => part.type !== "text") });

/** Neste pedido, as últimas ferramentas falharam todas. Insistir só faz a pessoa esperar. */
function stuck(turn: Context["messages"]): boolean {
  const results = turn.filter((message) => message.role === "toolResult").slice(-MOST_FAILURES);
  return results.length === MOST_FAILURES && results.every(failedResult);
}
/** O mesmo pedido, mas só para responder: sem ferramentas. */
function answerNow({ tools: _, ...context }: Context): Context {
  return remark(context, NUDGE_STUCK);
}
const remark = (context: Context, content: string): Context => ({ ...context, messages: [...context.messages, { role: "user", content, timestamp: Date.now() }] });

/** O que se vai entregando a quem pediu a resposta. */
export class Relay implements AsyncIterable<Event> {
  readonly #events: Event[] = [];
  #more: (() => void) | undefined;
  #ended = false;
  #broken: unknown;
  #finish!: (answer: Answer) => void;
  readonly #answer = new Promise<Answer>((ok) => { this.#finish = ok; });

  push(event: Event): void {
    this.#events.push(event);
    if (event.type === "done" || event.type === "error") {
      this.#ended = true;
      this.#finish(event.type === "done" ? event.message : event.error);
    }
    this.#more?.();
  }

  /** Não vem mais nada: acabou a meio ou falhou. */
  close(error?: unknown): void {
    this.#ended = true;
    this.#broken = error;
    this.#more?.();
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<Event> {
    for (let at = 0; ; at++) {
      while (at >= this.#events.length) {
        if (this.#broken !== undefined) throw this.#broken;
        if (this.#ended) return;
        await new Promise<void>((ok) => { this.#more = ok; });
      }
      yield this.#events[at]!;
    }
  }

  result(): Promise<Answer> { return this.#answer; }
}

/** Já se pode começar a falar: há uma frase inteira ou bastante texto. */
const SENTENCE = /[\p{L}\p{N}]["”»)*]*[.!?…:]["”»)*]*(?:\s|$)/u;
const ENOUGH = 80;

type Start = (signal: AbortSignal) => Promise<AsyncIterable<Event>>;
interface Race { readonly events: Relay; readonly ready: Promise<boolean>; readonly stop: AbortController }

/** Um pedido ao modelo. `ready` diz quando já serve, ou falso se falhou. */
function run(start: Start, signal: AbortSignal | undefined): Race {
  const stop = new AbortController();
  const events = new Relay();
  let tell!: (good: boolean) => void;
  const ready = new Promise<boolean>((ok) => { tell = ok; });
  void (async () => {
    let said = "";
    for await (const event of await start(signal ? AbortSignal.any([signal, stop.signal]) : stop.signal)) {
      events.push(event);
      if (event.type === "text_delta") said += event.delta;
      // Começar não chega: o modelo já abriu o texto logo e demorou 13 segundos a escrevê-lo.
      if (event.type === "error") tell(false);
      else if (event.type === "done" || event.type === "toolcall_end" || said.length >= ENOUGH || SENTENCE.test(said)) tell(true);
    }
    events.close();
    tell(false);
  })().catch((error: unknown) => { events.close(error ?? new Error("o pedido ao modelo falhou")); tell(false); });
  return { events, ready, stop };
}

/** Faz o pedido e, se o modelo demorar, faz outro igual. Fica o que servir primeiro, e o outro pára. */
async function quickest(start: Start, signal: AbortSignal | undefined, slowMs: number, onSlow: () => void): Promise<Relay> {
  const first = run(start, signal);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((ok) => { timer = setTimeout(() => ok("late"), slowMs); });
  const early = await Promise.race([first.ready, late]).finally(() => clearTimeout(timer));
  if (early !== "late" || signal?.aborted) return first.events;
  onSlow();
  const second = run(start, signal);
  const good = (race: Race) => race.ready.then((ok) => ok ? race : Promise.reject(new Error("falhou")));
  const won = await Promise.any([good(first), good(second)]).catch(() => first);
  (won === first ? second : first).stop.abort();
  return won.events;
}

export interface Notes {
  readonly slow: () => void;
  /** Vieram duas chamadas coladas numa só e separaram-se. */
  readonly split: () => void;
  /** As ferramentas falharam de seguida e responde-se sem elas. */
  readonly stuck: () => void;
  readonly promised: (again: boolean) => void;
  /** Quanto demorou até haver uma frase ou uma ferramenta, e até ao fim. */
  readonly timed: (firstMs: number, allMs: number) => void;
}

/**
 * O modelo gratuito diz às vezes "vou pesquisar" e pára aí. Isto segura o princípio da resposta até se
 * saber: se só prometeu, pede-se-lhe que faça; se prometeu e fez, a promessa não se ouve.
 */
export function steady(streamFn: StreamFn, notes: Notes, slowMs = SLOW_MS): StreamFn {
  return (model, given, options) => {
    const out = new Relay();
    const turn = given.messages.slice(given.messages.findLastIndex((message) => message.role === "user"));
    const acted = turn.some((message) => message.role === "toolResult");
    const giveUp = stuck(turn);
    const { failed, done } = outcome(turn);
    const undone = nudgeUndone(failed);
    const offered = (tool: string) => !acted && given.tools?.some(({ name }) => name === tool) === true;
    /** Diz que fez o que nenhuma ferramenta fez. Guardar conta só nesta volta, porque é sempre de uma coisa nova. */
    const claimed = (text: string): "save" | "deed" | undefined => {
      if (WRITES.test(wish)) return undefined;
      if (given.tools?.some(({ name }) => name === SAVE) && saved(text) && !worked(turn, /./)) return "save";
      const flat = plain(text);
      return given.tools?.length && !elsewhere && DEEDS.some(({ said, tools }) => said.test(flat) && !worked(given.messages, tools)) ? "deed" : undefined;
    };
    const wish = plain(spoken(given.messages.slice(0, given.messages.findLastIndex(({ role }) => role === "user") + 1)));
    const elsewhere = given.messages.some((message) => message.role === "user" && ELSEWHERE.test(JSON.stringify(message.content)));
    const ordered = (text: string) => saved(text) && SAVE_ORDER.test(wish) && !worked(given.messages, /^astro_memory_save$/) || DEEDS.some(({ said, order }) => said.test(plain(text)) && order.test(wish));
    const hers = acted ? "" : spoken(given.messages);
    const told = hers !== "" && hers.length < 500 && plain(hers).split(/\s+/).length > 1 && !new RegExp(`\\b${HELLO}\\b`).test(plain(hers));
    const mails = offered(MAIL);
    const context = giveUp ? answerNow(given) : failed.length ? remark(given, undone) : given;
    if (giveUp) notes.stuck();
    /** A resposta que a pessoa já ouviu, quando ainda lhe faltava alguma coisa. */
    let before: Answer | undefined;
    const pump = async () => {
      let asked: Context = context;
      let sending: Options = options;
      const emit = (event: Event) => {
        if (!before) return out.push(event);
        if (event.type !== "start") out.push(after(event, before));
      };
      for (let tries = 0; ; tries++) {
        /** Escreveu a chamada como texto. */
        let typed = false;
        let more: string | undefined;
        const began = Date.now();
        const events = await quickest(async (signal) => mend(await streamFn(model, asked, { ...sending, signal }), notes.split, () => { typed = true; }), options?.signal, slowMs, notes.slow);
        const firstMs = Date.now() - began;
        const held: Event[] = [];
        let said = "";
        let state: "holding" | "open" | "acting" = "holding";
        /** Quantas partes de texto se tiraram antes da ferramenta. */
        let gone = 0;
        let ended: Answer | undefined;
        const take = (event: Event) => {
          if (state === "open") {
            // Já se ouviu: se parou a meio, o que faltava vem a seguir, na mesma resposta.
            if (event.type === "done" && tries === 0 && !giveUp && context.tools?.length && !calls(event.message)) {
              const words = textOf(event.message);
              const claim = claimed(words);
              more = typed ? NUDGE_TYPED : claim ? claim === "save" ? NUDGE_SAVE : NUDGE_CLAIM : trails(words) && !worked(turn, LATER_TOOLS) ? NUDGE : undefined;
              if (more) { before = event.message; return; }
            }
            return emit(event);
          }
          if (state === "acting") return emit(without(event, gone));
          if (event.type === "done") { ended = event.message; return; }
          held.push(event);
          if (event.type === "text_delta") said += event.delta;
          const acting = event.type === "toolcall_start";
          const tool = acting ? event.partial.content[event.contentIndex] : undefined;
          if (acting && promises(said, acted) && !(tool?.type === "toolCall" && SLOW_TOOL.test(tool.name))) {
            state = "acting";
            gone = new Set(held.filter((one) => one.type === "text_start").map((one) => one.contentIndex)).size;
            for (const one of held) if (!one.type.startsWith("text_")) emit(without(one, one.type === "start" ? 0 : gone));
          } else if (acting || event.type === "error" || event.type === "text_delta" && failed.length === 0 && !undecided(said, acted) && !(mails && drafting(said)) && !(told && greeting(said)) && !claimed(said) && !typed) {
            state = "open";
            for (const one of held) emit(one);
          }
        };
        for await (const event of events) take(event);
        notes.timed(firstMs, Date.now() - began);
        if (more) {
          notes.promised(true);
          asked = remark({ ...context, messages: [...context.messages, before!] }, more + HEARD);
          continue;
        }
        if (state !== "holding") return;
        if (!ended) throw new Error("a resposta do modelo acabou a meio");
        const words = textOf(ended);
        const wrote = typed && !calls(ended);
        const empty = !wrote && hollow(ended);
        // Já se ouviu uma resposta inteira, e não havia mais nada a dizer.
        if (before && empty) return out.push({ type: "done", reason: "stop", message: before });
        const lies = !calls(ended) && !empty && !honest(words, failed, done);
        const promised = !calls(ended) && !underway(turn) && (giveUp || context.tools?.length) && promises(words, acted);
        const draft = tries === 0 && mails && !calls(ended) && drafts(words);
        const greeted = tries === 0 && told && !calls(ended) && greets(words);
        const claim = calls(ended) || lies ? undefined : claimed(words);
        const kept = claim !== undefined && (tries === 0 || ordered(words));
        const maybe = tries === 0 && !acted && !calls(ended) && context.tools?.length && intends(words);
        if (!wrote && !empty && !lies && !promised && !maybe && !draft && !greeted && !kept) {
          for (const one of held) emit(one);
          return emit({ type: "done", reason: ended.stopReason === "length" ? "length" : ended.stopReason === "toolUse" ? "toolUse" : "stop", message: ended });
        }
        // Uma resposta que diz feito o que falhou só se corrige uma vez: depois diz-se a verdade por ela.
        const last = tries === MOST_RETRIES || !empty && (giveUp || lies && tries > 0);
        notes.promised(!last);
        if (last) return say(emit, { ...ended, content: [{ type: "text", text: empty ? NO_WORDS : lies ? undoneText(done, failed) : kept && !promised ? NOT_DONE : GAVE_UP }] });
        asked = remark(empty || wrote && !words ? context : { ...context, messages: [...context.messages, ended] }, wrote ? NUDGE_TYPED : empty ? NUDGE_EMPTY : lies ? undone : promised ? NUDGE : draft ? NUDGE_MAIL : greeted ? nudgeGreeted(hers) : kept ? claim === "save" ? NUDGE_SAVE : NUDGE_CLAIM : NUDGE_INTENT);
        // Depois de falhar uma vez, já não pode responder só com palavras.
        sending = tries === 0 || empty || lies ? options : { ...options, onPayload: async (payload, target) => ({ ...(await options?.onPayload?.(payload, target) ?? payload) as object, tool_choice: "required" }) };
      }
    };
    void pump().catch((error: unknown) => out.push(before && !options?.signal?.aborted ? { type: "done", reason: "stop", message: before } : failure(model, options?.signal?.aborted === true, error)));
    return out;
  };
}

/** O mesmo acontecimento, a seguir a uma resposta que já se entregou. */
function after(event: Event, before: Answer): Event {
  const joined = (answer: Answer): Answer => {
    const first = answer.content.findIndex((part) => part.type === "text" && part.text !== "");
    return { ...answer, content: [...before.content, ...answer.content.map((part, at) => at === first && part.type === "text" ? { ...part, text: ` ${part.text}` } : part)] };
  };
  if (event.type === "done") return { ...event, message: joined(event.message) };
  if (event.type === "error") return { ...event, error: joined(event.error) };
  const partial = "partial" in event && event.partial ? { partial: joined(event.partial) } : {};
  const text = event.type === "text_start" ? {} : event.type === "text_end" ? { content: ` ${event.content}` } : {};
  return { ...event, ...text, ...partial, ..."contentIndex" in event && { contentIndex: event.contentIndex + before.content.length } } as Event;
}

/** Um acontecimento sem as partes de texto que vieram antes da ferramenta. */
function without(event: Event, gone: number): Event {
  if (event.type === "done") return { ...event, message: bare(event.message) };
  if (event.type === "error") return event;
  const partial = "partial" in event && event.partial ? { partial: bare(event.partial) } : {};
  return { ...event, ...partial, ..."contentIndex" in event && { contentIndex: event.contentIndex - gone } } as Event;
}

function say(emit: (event: Event) => void, message: Answer): void {
  const text = textOf(message);
  emit({ type: "start", partial: { ...message, content: [] } });
  emit({ type: "text_start", contentIndex: 0, partial: { ...message, content: [{ type: "text", text: "" }] } });
  emit({ type: "text_delta", contentIndex: 0, delta: text, partial: message });
  emit({ type: "text_end", contentIndex: 0, content: text, partial: message });
  emit({ type: "done", reason: "stop", message });
}

function failure(model: Parameters<StreamFn>[0], aborted: boolean, error: unknown): Event {
  const reason = aborted ? "aborted" : "error";
  return {
    type: "error", reason,
    error: {
      role: "assistant", content: [], api: model.api, provider: model.provider, model: model.id, stopReason: reason, timestamp: Date.now(),
      errorMessage: error instanceof Error ? error.message : String(error),
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    },
  };
}
