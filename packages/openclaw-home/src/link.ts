import { spawnSync } from "node:child_process";
import { LinkProblem, names, type Account, type Accounts } from "./accounts.ts";

/** O que a página mostra enquanto a pessoa liga uma conta. Nunca leva o que ela escreveu. */
export interface LinkView {
  readonly account: Account;
  /** code: falta o código do Smart Life. scan: ler o QR. login: entrar na Amazon. */
  readonly step: "code" | "scan" | "login" | "working" | "done";
  readonly problem?: string;
  /** O código QR, linha a linha: 1 é escuro. */
  readonly qr?: readonly string[];
  readonly found?: readonly string[];
}

/** Desenha o código como uma grelha, para a página o pintar sem imagens. */
export function qrRows(data: string): string[] {
  const { stdout, status } = spawnSync("qrencode", ["-t", "ASCII", "-l", "Q", "-m", "0"], { input: data, encoding: "utf8" });
  if (status !== 0) throw new Error("Não foi possível desenhar o código QR.");
  // Cada quadrado são dois caracteres.
  return stdout.split("\n").filter(Boolean).map((line) => line.replace(/(.)./g, (_, one: string) => (one === "#" ? "1" : "0")));
}

/** A ligação de uma conta, passo a passo. Há uma de cada vez. */
export class Linker {
  #view: LinkView | undefined;
  #flow: string | undefined;
  readonly #accounts: Pick<Accounts, "scan" | "scanned" | "login" | "health" | "read" | "cancel">;
  readonly #draw: (data: string) => string[];
  readonly #log: (message: string) => void;
  /** O código do Smart Life da última ligação que funcionou. Nunca sai daqui. */
  readonly #saved: () => string | undefined;
  #userCode: string | undefined;

  constructor(accounts: Pick<Accounts, "scan" | "scanned" | "login" | "health" | "read" | "cancel">, draw = qrRows, log: (message: string) => void = console.error, saved: () => string | undefined = () => undefined) {
    this.#accounts = accounts;
    this.#draw = draw;
    this.#log = log;
    this.#saved = saved;
  }

  get view(): LinkView | undefined { return this.#view; }

  start(account: Account): LinkView {
    // Um passo a meio acaba primeiro: pode estar a gravar a conta.
    if (this.#view?.step === "working") return this.#view;
    this.stop();
    this.#view = { account, step: account === "smartlife" ? "code" : "login" };
    const userCode = account === "smartlife" ? this.#userCode ?? this.#saved() : undefined;
    return userCode === undefined ? this.#view : this.answer({ userCode })!;
  }

  stop(): void {
    if (this.#view?.step === "working") return;
    if (this.#flow) void this.#accounts.cancel(this.#flow);
    this.#flow = this.#view = undefined;
  }

  /** Responde logo com "working". O resultado aparece em `view`. */
  answer(input: Readonly<Record<string, unknown>>): LinkView | undefined {
    const now = this.#view;
    if (!now || now.step === "working" || now.step === "done") return now;
    const text = (name: string) => (typeof input[name] === "string" ? input[name].trim() : "");
    const work = async (): Promise<LinkView | undefined> => {
      const { account, step } = now;
      if (step === "code") {
        if (!text("userCode")) throw new LinkProblem("Falta o código do usuário.");
        this.#userCode = undefined;
        const { flow, qr } = await this.#accounts.scan(text("userCode"));
        this.#flow = flow;
        this.#userCode = text("userCode");
        return { account, step: "scan", qr: this.#draw(qr) };
      }
      if (step === "scan") {
        const again = await this.#accounts.scanned(this.#flow!);
        if (again) {
          this.#flow = again.flow;
          return { account, step, qr: this.#draw(again.qr), problem: again.problem };
        }
        this.#flow = undefined;
      } else await this.#accounts.login({ username: text("username"), password: typeof input["password"] === "string" ? input["password"] : "", code: text("code") });
      if (await this.#accounts.health(account) !== "linked") throw new LinkProblem("A conta ficou ligada, mas ainda não responde. Peça ao ASTRO para sincronizar daqui a pouco.");
      const house = await this.#accounts.read();
      return { account, step: "done", found: account === "alexa" ? house.echoes.map(({ name }) => name) : names({ ...house, echoes: [] }) };
    };
    this.#view = { account: now.account, step: "working" };
    void work().then((next) => { this.#view = next; }, (error: unknown) => {
      if (!(error instanceof LinkProblem)) this.#log(`ligar ${now.account}: ${error instanceof Error ? error.message : String(error)}`);
      // Um código QR que falhou já não serve: volta-se ao princípio.
      if (this.#flow) { void this.#accounts.cancel(this.#flow); this.#flow = undefined; }
      this.#view = {
        account: now.account, step: now.account === "smartlife" ? "code" : "login",
        problem: error instanceof LinkProblem ? error.message : "Algo falhou deste lado. Tente de novo.",
      };
    });
    return this.#view;
  }
}
