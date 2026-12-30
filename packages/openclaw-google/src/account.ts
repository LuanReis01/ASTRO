/** O mínimo para ver o calendário, criar e mudar eventos, ler e-mail e enviar. Nada aqui permite apagar e-mail. */
export const SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
] as const;

export interface Credentials {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly refreshToken: string;
}

export interface Hosts { readonly auth: string; readonly token: string; readonly calendar: string; readonly mail: string; /** Para enviar com anexos, que não cabem no endereço normal. */ readonly upload: string }

const GOOGLE: Hosts = {
  auth: "https://accounts.google.com/o/oauth2/v2/auth",
  token: "https://oauth2.googleapis.com",
  calendar: "https://www.googleapis.com/calendar/v3",
  mail: "https://gmail.googleapis.com/gmail/v1/users/me",
  upload: "https://gmail.googleapis.com/upload/gmail/v1/users/me",
};

/** Os testes usam um Google falso, que só pode estar na própria máquina. */
export function hosts(fake = process.env["ASTRO_GOOGLE_FALSO"]): Hosts {
  if (!fake) return GOOGLE;
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(fake)) throw new Error("ASTRO_GOOGLE_FALSO só aceita http://127.0.0.1:PORTA");
  return { auth: `${fake}/auth`, token: fake, calendar: `${fake}/calendar/v3`, mail: `${fake}/gmail/v1/users/me`, upload: `${fake}/upload/gmail/v1/users/me` };
}

const KEY = Symbol.for("astro.google.credentials");
const shared = globalThis as { [KEY]?: Credentials };

/** Lê as credenciais e tira-as do ambiente, para os programas que o Gateway abre não as herdarem. */
export function takeCredentials(env: NodeJS.ProcessEnv = process.env): Credentials | undefined {
  const [clientId, clientSecret, refreshToken] = ["ID", "SECRET", "TOKEN"].map((name) => env[`ASTRO_GOOGLE_${name}`]);
  for (const name of ["ID", "SECRET", "TOKEN"]) delete env[`ASTRO_GOOGLE_${name}`];
  if (clientId && clientSecret && refreshToken) shared[KEY] = { clientId, clientSecret, refreshToken };
  return shared[KEY];
}

export class GoogleError extends Error {
  readonly status: number;
  constructor(message: string, status = 0) { super(message); this.status = status; }
}

const RELINK = "A ligação à conta Google deixou de ser aceita. É preciso ligar de novo na VM, com: sudo astro google";
const TIMEOUT_MS = 15_000;
/** Um anexo de 20 MB leva o seu tempo. */
const LONG_MS = 90_000;

function explain(status: number, reason: string): GoogleError {
  if (status === 401) return new GoogleError(RELINK, status);
  if (/accessNotConfigured|SERVICE_DISABLED/.test(reason)) {
    return new GoogleError("Esta API está desligada no projeto do Google. É preciso ativar a Gmail API e a Google Calendar API.", status);
  }
  if (status === 429 || /rateLimitExceeded|quotaExceeded/i.test(reason)) return new GoogleError("O Google pediu para abrandar. Tente daqui a alguns minutos.", status);
  if (status === 403) return new GoogleError("O Google recusou: falta uma permissão. Ligue a conta de novo e aceite todas as permissões.", status);
  if (status === 404) return new GoogleError("O Google não encontrou esse item.", status);
  if (status >= 500) return new GoogleError("O Google está com problemas agora. Tente mais tarde.", status);
  return new GoogleError(`O Google recusou o pedido (${status}).`, status);
}

export type Query = Readonly<Record<string, string | number | boolean | readonly string[] | undefined>>;

/** Fala com o Google. As mensagens de erro nunca levam o que o Google respondeu, que pode ter dados pessoais. */
export class Account {
  readonly hosts: Hosts;
  readonly #credentials: Credentials;
  #access: { readonly token: string; readonly until: number } | undefined;
  #renewing: Promise<string> | undefined;
  #refusedSince: number | undefined;

  constructor(credentials: Credentials, at: Hosts = hosts()) {
    this.#credentials = credentials;
    this.hosts = at;
  }

  /** Desde quando o Google recusa a conta. Só passa ligando-a de novo. */
  get refusedSince(): number | undefined { return this.#refusedSince; }

  async get<T>(url: string, query: Query = {}, signal?: AbortSignal): Promise<T> { return this.#call(url, query, undefined, signal); }
  async post<T>(url: string, body: object, query: Query = {}, signal?: AbortSignal): Promise<T> { return this.#call(url, query, body, signal); }
  /** Troca o item inteiro: o que não for no corpo perde-se. */
  async put<T>(url: string, body: object, query: Query = {}, signal?: AbortSignal): Promise<T> { return this.#call(url, query, body, signal, "PUT"); }

  /** O mesmo que `get`, com tempo para um ficheiro. */
  async getLarge<T>(url: string, signal?: AbortSignal): Promise<T> { return this.#call(url, {}, undefined, signal, "GET", LONG_MS); }
  /** Envia um corpo que já não é JSON, como um e-mail com anexos. */
  async upload<T>(url: string, query: Query, type: string, bytes: Buffer): Promise<T> { return this.#call(url, query, { type, bytes: new Uint8Array(bytes) }, undefined, "POST", LONG_MS); }

  async #call<T>(url: string, query: Query, body: object | undefined, signal: AbortSignal | undefined, method = body ? "POST" : "GET", timeoutMs = TIMEOUT_MS): Promise<T> {
    const raw = body && "bytes" in body ? body as { readonly type: string; readonly bytes: Uint8Array<ArrayBuffer> } : undefined;
    const address = new URL(url);
    for (const [name, value] of Object.entries(query)) {
      for (const one of Array.isArray(value) ? value : [value]) if (one !== undefined) address.searchParams.append(name, String(one));
    }
    const send = async (token: string) => request(address, {
      method,
      headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": raw?.type ?? "application/json" } : {}) },
      ...(body ? { body: raw?.bytes ?? JSON.stringify(body) } : {}),
    }, signal, timeoutMs);
    let answer = await send(await this.#token());
    if (answer.status === 401) {
      // Foi recusado antes de fazer alguma coisa, por isso pode repetir-se com um acesso novo.
      this.#access = undefined;
      answer = await send(await this.#token());
    }
    if (!answer.ok) throw explain(answer.status, answer.text);
    return JSON.parse(answer.text) as T;
  }

  #token(): Promise<string> {
    if (this.#access && this.#access.until > Date.now()) return Promise.resolve(this.#access.token);
    return this.#renewing ??= this.#renew().finally(() => { this.#renewing = undefined; });
  }

  async #renew(): Promise<string> {
    const { clientId, clientSecret, refreshToken } = this.#credentials;
    const answer = await request(new URL(`${this.hosts.token}/token`), {
      method: "POST",
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" }),
    });
    if (/invalid_grant|invalid_client|unauthorized_client/.test(answer.text) && !answer.ok) {
      this.#refusedSince ??= Date.now();
      throw new GoogleError(RELINK, 401);
    }
    if (!answer.ok) throw explain(answer.status, answer.text);
    const { access_token, expires_in = 3600 } = JSON.parse(answer.text) as { access_token: string; expires_in?: number };
    this.#refusedSince = undefined;
    this.#access = { token: access_token, until: Date.now() + (expires_in - 60) * 1000 };
    return access_token;
  }
}

export async function request(url: URL, init: RequestInit, signal?: AbortSignal, timeoutMs = TIMEOUT_MS): Promise<{ status: number; ok: boolean; text: string }> {
  const limit = AbortSignal.timeout(timeoutMs);
  try {
    // Um redirecionamento levaria a autorização para outro endereço.
    const response = await fetch(url, { ...init, redirect: "error", signal: signal ? AbortSignal.any([limit, signal]) : limit });
    return { status: response.status, ok: response.ok, text: await response.text() };
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new GoogleError("O Google não respondeu.");
  }
}
