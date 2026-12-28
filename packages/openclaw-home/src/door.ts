import type { OpenClawPluginApi } from "openclaw/plugin-sdk/plugin-entry";
import type { Account } from "./accounts.ts";
import type { AccountsClient } from "./service.ts";

/** Quanto tempo o quadro fica à espera da pessoa. */
const OPEN_MS = 15 * 60_000;

/** A conversa em que a pessoa pediu para ligar uma conta: é só nela que o quadro aparece. */
export class Door {
  #open: { readonly sessionKey: string; readonly until: number } | undefined;
  readonly #accounts: AccountsClient;
  constructor(accounts: AccountsClient) { this.#accounts = accounts; }

  async open(account: Account, sessionKey: string): Promise<void> {
    await this.#accounts.start(account);
    this.#open = { sessionKey, until: Date.now() + OPEN_MS };
  }

  isOpen(sessionKey: unknown): boolean {
    return this.#open !== undefined && this.#open.sessionKey === sessionKey && Date.now() < this.#open.until;
  }

  close(): void { this.#open = undefined; }

  /** O que a página usa. O que a pessoa escreve aqui não passa pela conversa nem pelo modelo. */
  register(api: OpenClawPluginApi): void {
    // Só o dono: a página dele tem este acesso, um dispositivo limitado não.
    const scope = { scope: "operator.admin" as const };
    const failed = (respond: (ok: boolean, answer?: unknown, error?: { code: string; message: string }) => void, error: unknown) =>
      respond(false, undefined, { code: "UNAVAILABLE", message: (error as Error).message });

    api.registerGatewayMethod("astro.home.link.get", async ({ params: { sessionKey }, respond }) => {
      if (!this.isOpen(sessionKey)) return respond(true, { link: null });
      await this.#accounts.view().then((link) => respond(true, { link }), (error) => failed(respond, error));
    }, scope);

    api.registerGatewayMethod("astro.home.link.answer", async ({ params: { sessionKey, ...input }, respond }) => {
      if (!this.isOpen(sessionKey)) return respond(true, { link: null });
      await this.#accounts.answer(input).then((link) => respond(true, { link }), (error) => failed(respond, error));
    }, scope);

    api.registerGatewayMethod("astro.home.link.stop", async ({ params: { sessionKey }, respond }) => {
      if (this.isOpen(sessionKey)) {
        this.close();
        await this.#accounts.stop().catch(() => undefined);
      }
      respond(true, {});
    }, scope);
  }
}
