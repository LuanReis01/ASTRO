export const HOME_URL = "http://127.0.0.1:8123";

/** Envia um comando ao Home Assistant e devolve a resposta. */
export type Send = <T = unknown>(command: { readonly type: string } & Record<string, unknown>) => Promise<T>;

interface Answer {
  readonly id?: number;
  readonly type: string;
  readonly success?: boolean;
  readonly result?: unknown;
  readonly error?: { readonly message?: string };
}

const TIMEOUT_MS = 15_000;

/** Abre uma ligação, corre `run` e fecha-a. Os pedidos são raros, por isso não fica nenhuma aberta. */
export async function withHome<T>(url: string, token: string, run: (send: Send) => Promise<T>): Promise<T> {
  const socket = new WebSocket(`${url.replace(/^http/, "ws")}/api/websocket`);
  const waiting = new Map<number, { ok: (value: unknown) => void; fail: (error: Error) => void }>();
  let last = 0;
  let broken: Error | undefined;
  try {
    await new Promise<void>((ok, fail) => {
      const lost = () => {
        broken = new Error("O Home Assistant não responde.");
        fail(broken);
        for (const { fail: reject } of waiting.values()) reject(broken);
      };
      const timer = setTimeout(lost, TIMEOUT_MS);
      socket.addEventListener("error", lost);
      socket.addEventListener("close", lost);
      socket.addEventListener("message", ({ data }) => {
        const answer = JSON.parse(String(data)) as Answer;
        if (answer.type === "auth_required") socket.send(JSON.stringify({ type: "auth", access_token: token }));
        if (answer.type === "auth_invalid") fail(new Error("O Home Assistant recusou o acesso do ASTRO."));
        if (answer.type === "auth_ok") { clearTimeout(timer); ok(); }
        if (answer.type !== "result" || answer.id === undefined) return;
        const { ok: resolve, fail: reject } = waiting.get(answer.id) ?? {};
        if (answer.success) resolve?.(answer.result);
        else reject?.(new Error(`O Home Assistant recusou: ${answer.error?.message ?? "sem razão"}`));
      });
    });
    return await run(<R>(command: { type: string }) => new Promise<R>((ok, fail) => {
      if (broken) return fail(broken);
      const id = ++last;
      const timer = setTimeout(() => fail(new Error("O Home Assistant não respondeu a tempo.")), TIMEOUT_MS);
      const settle = <V>(done: (value: V) => void) => (value: V) => { clearTimeout(timer); waiting.delete(id); done(value); };
      waiting.set(id, { ok: settle(ok as (value: unknown) => void), fail: settle(fail) });
      socket.send(JSON.stringify({ ...command, id }));
    }));
  } finally {
    socket.close();
  }
}
