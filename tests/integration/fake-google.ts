import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export const CLIENT = { id: "123456-teste.apps.googleusercontent.com", secret: "segredo-falso-so-para-teste" };
const REFRESH = "renovar-falso-so-para-teste";
const SCOPES = "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly "
  + "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send";

export interface FakeMail {
  readonly id: string; readonly from: string; readonly subject: string; readonly text: string;
  /** Quando chegou. Só conta nas pesquisas com after:. */
  readonly at?: Date;
  readonly files?: ReadonlyArray<{ readonly name: string; readonly mimeType: string; readonly bytes: Buffer }>;
}
type Json = Record<string, unknown>;

/** Faz de Google: entrada na conta, calendário e Gmail. Só confirma o que o ASTRO lhe envia. */
export async function startFakeGoogle({ port = 0, events = [], mails = [] }: { port?: number; events?: Json[]; mails?: FakeMail[] } = {}) {
  const codes = new Map<string, URLSearchParams>();
  const created: Json[] = [];
  const sent: Array<{ readonly raw: string; readonly threadId?: string }> = [];
  const asked: string[] = [];
  let access = 0;
  let granted = SCOPES;
  let revoked = false;
  let broken = false;

  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (d) => (raw += d)).on("end", () => {
      const url = new URL(req.url!, "http://falso");
      const reply = (status: number, body: Json) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
      const refuse = (status: number, reason: string) => reply(status, { error: { code: status, errors: [{ reason }] } });

      if (url.pathname === "/auth") {
        // A pessoa aceita: o Google manda o browser para o endereço de volta.
        codes.set(`codigo-${codes.size}`, url.searchParams);
        const back = new URL(url.searchParams.get("redirect_uri")!);
        back.search = new URLSearchParams({ state: url.searchParams.get("state")!, code: `codigo-${codes.size - 1}`, scope: granted }).toString();
        res.writeHead(302, { location: back.href });
        return res.end();
      }
      if (url.pathname === "/revoke") { revoked = true; return reply(200, {}); }
      if (url.pathname === "/token") {
        const form = new URLSearchParams(raw);
        if (form.get("client_id") !== CLIENT.id || form.get("client_secret") !== CLIENT.secret) return reply(401, { error: "invalid_client" });
        if (form.get("grant_type") === "authorization_code") {
          const asked = codes.get(form.get("code") ?? "");
          codes.delete(form.get("code") ?? "");
          const proof = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
          if (!asked || asked.get("code_challenge") !== proof || asked.get("redirect_uri") !== form.get("redirect_uri")) return reply(400, { error: "invalid_grant" });
          return reply(200, { access_token: `acesso-${++access}`, refresh_token: REFRESH, expires_in: 3599, scope: granted });
        }
        if (revoked || form.get("refresh_token") !== REFRESH) return reply(400, { error: "invalid_grant" });
        return reply(200, { access_token: `acesso-${++access}`, expires_in: 3599, scope: granted });
      }

      if (req.headers.authorization !== `Bearer acesso-${access}` || revoked) return refuse(401, "authError");
      asked.push(`${req.method} ${url.pathname}${url.search}`);
      if (broken) return refuse(503, "backendError");
      if (url.pathname === "/calendar/v3/users/me/calendarList") {
        return reply(200, { items: [{ id: "eu@example.com", summary: "eu", primary: true }, { id: "escondido", summary: "Escondido" }] });
      }
      if (url.pathname === "/calendar/v3/calendars/primary/events" && req.method === "POST") {
        const event = { ...JSON.parse(raw) as Json, id: `novo${created.length}`, htmlLink: "https://calendar.google.com/x", creator: { self: true }, organizer: { self: true } };
        created.push(event);
        return reply(200, event);
      }
      const one = /^\/calendar\/v3\/calendars\/primary\/events\/(\w+)$/.exec(url.pathname)?.[1];
      if (one) {
        const from = [events, created].find((list) => list.some(({ id }) => id === one));
        const at = from?.findIndex(({ id }) => id === one) ?? -1;
        if (!from) return refuse(404, "notFound");
        // Troca o evento inteiro, como o Google. Um cancelado continua a poder ler-se, e a voltar.
        if (req.method === "PUT") {
          const next = JSON.parse(raw) as Json;
          const now = Number(from[at]!["sequence"] ?? 0);
          if (Number(next["sequence"] ?? 0) < now) return refuse(400, "invalidSequence");
          from[at] = { ...next, id: one, sequence: now + 1 };
        }
        return reply(200, from[at]!);
      }
      if (/^\/calendar\/v3\/calendars\/[^/]+\/events$/.test(url.pathname)) {
        const [min, max] = ["timeMin", "timeMax"].map((name) => Date.parse(url.searchParams.get(name)!)) as [number, number];
        const startOf = (event: Json) => { const { date, dateTime } = event["start"] as { date?: string; dateTime?: string }; return Date.parse(dateTime ?? `${date}T00:00:00Z`); };
        return reply(200, { items: [...events, ...created].filter((event) => event["status"] !== "cancelled" && startOf(event) >= min && startOf(event) < max) });
      }
      if (url.pathname === "/gmail/v1/users/me/profile") return reply(200, { emailAddress: "eu@example.com" });
      if (url.pathname === "/gmail/v1/users/me/messages") {
        // Das pesquisas do Gmail, só faz as que os avisos usam.
        const q = url.searchParams.get("q") ?? "";
        const after = /after:(\d+)/.exec(q)?.[1];
        const from = /from:"([^"]+)"/.exec(q)?.[1]?.toLowerCase();
        const found = mails.filter((mail) => (!after || (mail.at?.getTime() ?? 0) >= Number(after) * 1000) && (!from || mail.from.toLowerCase().includes(from)));
        return reply(200, { messages: found.slice(0, Number(url.searchParams.get("maxResults"))).map(({ id }) => ({ id, threadId: id })) });
      }
      if (url.pathname === "/gmail/v1/users/me/messages/send") {
        sent.push(JSON.parse(raw) as { raw: string; threadId?: string });
        return reply(200, { id: "enviado" });
      }
      if (url.pathname === "/upload/gmail/v1/users/me/messages/send") {
        // Só o que a documentação do Google aceita: primeiro os dados da conversa, depois o e-mail inteiro.
        const edge = /^multipart\/related; boundary=(\S+)$/.exec(req.headers["content-type"] ?? "")?.[1];
        const [, about, message] = edge === undefined ? [] : raw.split(`--${edge}\r\n`);
        if (url.searchParams.get("uploadType") !== "multipart" || !about?.startsWith("Content-Type: application/json") || !message?.startsWith("Content-Type: message/rfc822\r\n\r\n") || !raw.endsWith(`--${edge}--\r\n`)) return refuse(400, "badContent");
        const { threadId } = JSON.parse(about.split("\r\n\r\n")[1]!) as { threadId?: string };
        const text = message.slice("Content-Type: message/rfc822\r\n\r\n".length, message.lastIndexOf(`\r\n--${edge}--`));
        sent.push({ raw: Buffer.from(text).toString("base64url"), ...(threadId !== undefined && { threadId }) });
        return reply(200, { id: "enviado" });
      }
      const [, owner, at] = /^\/gmail\/v1\/users\/me\/messages\/(\w+)\/attachments\/anexo(\d+)$/.exec(url.pathname) ?? [];
      const file = mails.find(({ id }) => id === owner)?.files?.[Number(at)];
      if (file) return reply(200, { size: file.bytes.length, data: file.bytes.toString("base64url") });
      const mail = mails.find(({ id }) => url.pathname === `/gmail/v1/users/me/messages/${id}`);
      if (!mail) return refuse(404, "notFound");
      const headers = [
        { name: "From", value: mail.from }, { name: "To", value: "eu@example.com" }, { name: "Subject", value: mail.subject }, { name: "Message-ID", value: `<${mail.id}@example.com>` },
      ];
      return reply(200, {
        id: mail.id, threadId: `t${mail.id}`, labelIds: ["INBOX", "UNREAD"], snippet: mail.text.slice(0, 80), internalDate: String(mail.at?.getTime() ?? 1798358400000),
        payload: mail.files ? {
          mimeType: "multipart/mixed", headers,
          parts: [
            { mimeType: "text/plain", body: { data: Buffer.from(mail.text).toString("base64url") } },
            ...mail.files.map(({ name, mimeType, bytes }, n) => ({ mimeType, filename: name, body: { attachmentId: `anexo${n}`, size: bytes.length } })),
          ],
        } : { mimeType: "text/plain", headers, body: { data: Buffer.from(mail.text).toString("base64url") } },
      });
    });
  });
  await new Promise<void>((ok) => server.listen(port, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url,
    env: { ASTRO_GOOGLE_FALSO: url, ASTRO_GOOGLE_ID: CLIENT.id, ASTRO_GOOGLE_SECRET: CLIENT.secret, ASTRO_GOOGLE_TOKEN: REFRESH },
    created, asked, events,
    /** Os e-mails enviados, tal como saíram. */
    sent: () => sent.map(({ raw, threadId }) => ({ threadId, text: Buffer.from(raw, "base64url").toString() })),
    /** O acesso em uso deixa de servir, como ao fim de uma hora. */
    expire() { access++; },
    grant(scope: string) { granted = scope; },
    revoke() { revoked = true; },
    isRevoked: () => revoked,
    fail(value: boolean) { broken = value; },
    stop: () => new Promise((ok) => { server.closeAllConnections(); server.close(ok); }),
  };
}

// Na prova do instalador corre à parte: node fake-google.ts PORTA
if (import.meta.main) await startFakeGoogle({ port: Number(process.argv[2]) });
