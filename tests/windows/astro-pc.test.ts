import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { offerDocuments, type Documents, type Kept } from "../../packages/openclaw-documents/src/bridge.ts";
import { fetchDocument, PIECE, saveDocument } from "../../packages/openclaw-pc/src/files.ts";
import { Hub, type Answer } from "../../packages/openclaw-pc/src/hub.ts";
import { Island } from "../../packages/openclaw-pc/src/island.ts";
import { look, Network } from "../../packages/openclaw-pc/src/network.ts";

const AGENT = resolve(import.meta.dirname, "../../infra/windows/pc/astro-pc.ps1");
const TIDY = resolve(import.meta.dirname, "../../infra/windows/pc/tarefas/Arrumar Transferências.ps1");
const powershell = (...args: string[]) =>
  execFileSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", ...args], { encoding: "utf8", stdio: "pipe" });

/** Um título só deste teste, para não mexer no ASTRO verdadeiro que esteja aberto neste PC. */
const TITLE = `ASTRO teste ${process.pid}`;
const PAGE = `<!doctype html><title>${TITLE}</title><body>ASTRO<script>
setInterval(() => fetch("/pagina", { method: "POST", body: JSON.stringify({ width: innerWidth, height: innerHeight, focused: document.hasFocus() }) }).catch(() => {}), 200);
</script>`;
const LOOK = `Add-Type -TypeDefinition @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class Ver {
  public delegate bool Um(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct Caixa { public int E, C, D, B; }
  [DllImport("user32.dll")] public static extern bool EnumWindows(Um um, IntPtr l);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder t, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  public static string Frente() { var t = new StringBuilder(200); GetWindowText(GetForegroundWindow(), t, 200); return t.ToString(); }
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out Caixa c);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int l, int b, uint f);
  [DllImport("user32.dll")] public static extern void keybd_event(byte t, byte s, uint f, UIntPtr e);
  public static IntPtr Chamada(string titulo) { IntPtr a = IntPtr.Zero; EnumWindows((h, l) => { var t = new StringBuilder(200); GetWindowText(h, t, 200); if (IsWindowVisible(h) && t.ToString() == titulo) { a = h; return false; } return true; }, IntPtr.Zero); return a; }
  public static int De(uint quem) { int n = 0; EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); if (p == quem && IsWindowVisible(h)) n++; return true; }, IntPtr.Zero); return n; }
  public static void Carregar(byte tecla) { byte[] t = { 0x11, 0x12, 0x10, tecla }; foreach (byte b in t) keybd_event(b, 0, 0, UIntPtr.Zero); Array.Reverse(t); foreach (byte b in t) keybd_event(b, 0, 2, UIntPtr.Zero); }
}
'@
`;

/** O que só o Windows tem. O resto do agente está em tests/integration/memory/pc.test.ts. Não bloqueia, não suspende e não desliga. */
describe("o agente do PC no Windows PowerShell 5.1", { skip: process.platform !== "win32", timeout: 200_000 }, () => {
  const home = mkdtempSync(join(tmpdir(), "astro pc "));
  const base = join(home, "agente");
  const docs = join(home, "docs");
  const hub = new Hub(join(home, "hub", "computador.json"), 2000);
  const key = hub.register("teste");
  const island = new Island(join(home, "hub", "ilha.json"), 2000);
  /** As versões da ilha que o agente diz que já mostrou. */
  const seen: string[] = [];
  /** O que os atalhos de teclado pediram ao ASTRO. */
  const pressed: string[] = [];
  /** O que a página do ASTRO vê de si própria, dentro da janela. */
  let page: { width: number; height: number; focused: boolean; at: number } | undefined;
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const part of req.setEncoding("utf8")) raw += part;
    if (req.url === "/pagina" && req.method === "GET") return void res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(PAGE);
    if (req.url === "/pagina") {
      page = { ...JSON.parse(raw), at: Date.now() };
      return void res.writeHead(204).end();
    }
    if (req.method !== "POST") return void res.writeHead(404).end();
    const { answer, leaving, id, v } = JSON.parse(raw) as { answer?: Answer; leaving?: boolean; id?: string; v?: string };
    if (req.headers.authorization !== `Bearer ${key}`) return void res.writeHead(401).end();
    if (req.url === "/astro/pc/continuar") return void res.writeHead(hub.wanted(id!) ? 204 : 410).end();
    if (req.url === "/astro/pc/atalho") {
      pressed.push((JSON.parse(raw) as { do: string }).do);
      return void res.writeHead(204).end();
    }
    if (req.url === "/astro/pc/ilha") {
      seen.push(v!);
      return void res.writeHead(200, { "content-type": "application/json; charset=utf-8" }).end(JSON.stringify(await island.next(v, new AbortController().signal)));
    }
    const order = leaving ? undefined : await hub.next(answer ?? undefined, new AbortController().signal);
    if (!order) return void res.writeHead(204).end();
    res.writeHead(200, { "content-type": "application/json; charset=utf-8" }).end(JSON.stringify(order));
  });
  let agent: ChildProcess;
  let output = "";
  const act = (action: string, params: object = {}) => hub.call(action, params as Record<string, unknown>, 60_000) as Promise<Record<string, any>>;

  before(async () => {
    await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
    mkdirSync(join(base, "tarefas"), { recursive: true });
    mkdirSync(docs);
    writeFileSync(join(docs, "luz ação.txt"), "Conta da luz: ação");
    writeFileSync(join(base, "tarefas", "Dizer olá.ps1"), "\uFEFF'olá da tarefa'");
    writeFileSync(join(base, "tarefas", "Falhar.ps1"), "\uFEFFthrow 'correu mal'");
    // A lista verdadeira deste PC, com uma pasta só do teste.
    const list = JSON.parse(powershell("-Command", `[Console]::OutputEncoding = New-Object Text.UTF8Encoding; ConvertTo-Json @(Get-StartApps | Where-Object { $_.AppID -like '*WindowsCalculator*' } | ForEach-Object { @{ nome = 'Calculadora'; id = $_.AppID } })`));
    writeFileSync(join(base, "autorizado.json"), JSON.stringify({ pastas: [{ nome: "Documentos", caminho: docs }], aplicacoes: list, sites: [],
      atalhos: { janela: "Ctrl+Alt+Shift+F6", compacta: "Ctrl+Alt+Shift+F7", falar: "Ctrl+Alt+Shift+F8", parar: "A" } }));
    mkdirSync(join(home, "arranque"));
    powershell("-Command", `$l = (New-Object -ComObject WScript.Shell).CreateShortcut('${join(home, "arranque", "ASTRO.lnk")}'); $l.TargetPath = @("\${env:ProgramFiles(x86)}\\Microsoft\\Edge\\Application\\msedge.exe", "$env:ProgramFiles\\Microsoft\\Edge\\Application\\msedge.exe" | Where-Object { Test-Path -LiteralPath $_ })[0]; $l.Arguments = '--app=http://127.0.0.1:${(server.address() as AddressInfo).port}/pagina --user-data-dir="${join(home, "navegador")}" --no-first-run --no-default-browser-check'; $l.Save()`);
    powershell("-Command", `New-Object Management.Automation.PSCredential 'http://127.0.0.1:${(server.address() as AddressInfo).port}/astro/', (ConvertTo-SecureString '${key}' -AsPlainText -Force) | Export-Clixml -LiteralPath '${join(base, "acesso.xml")}'`);
    agent = spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", AGENT, "-Base", base, "-Titulo", TITLE, "-Arranque", join(home, "arranque")], { stdio: ["ignore", "pipe", "pipe"] });
    agent.stdout!.on("data", (d) => { output += d; });
    agent.stderr!.on("data", (d) => { output += d; });
    for (let i = 0; i < 100 && !hub.online; i++) await new Promise((ok) => setTimeout(ok, 200));
    assert.ok(hub.online, output);
  });
  after(async () => {
    agent?.kill();
    powershell("-Command", `Get-CimInstance Win32_Process -Filter "Name = 'msedge.exe'" | Where-Object { $_.CommandLine -like '*${join(home, "navegador")}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`);
    await new Promise((ok) => setTimeout(ok, 500));
    server.closeAllConnections();
    server.close();
    rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  });

  test("diz o estado, com acentos certos", async () => {
    const state = await act("status");
    assert.deepEqual([state["on"], state["folders"], state["tasks"]], [true, ["Documentos"], ["Dizer olá", "Falhar"]]);
    assert.ok(state["volume"] === null || (state["volume"] >= 0 && state["volume"] <= 100));
    assert.ok(Array.isArray(state["open_apps"]));
  });
  test("lista, lê, cria e move", async () => {
    assert.equal((await act("list", { search: "acao" }))["items"][0].path, "Documentos/luz ação.txt");
    assert.equal((await act("read", { path: "Documentos/luz ação.txt" }))["text"], "Conta da luz: ação");
    await act("write", { path: "Documentos/Novo/ideia.txt", content: "Olá" });
    assert.equal(readFileSync(join(docs, "Novo", "ideia.txt"), "utf8"), "\uFEFFOlá");
    await act("move", { path: "Documentos/Novo/ideia.txt", to: "Documentos/ideia ç.txt" });
    assert.ok(existsSync(join(docs, "ideia ç.txt")));
  });
  test("traz e guarda um documento inteiro, mesmo aberto noutro programa, e marca o que veio de fora", async () => {
    const file = Buffer.alloc(PIECE * 2 + 7, "conteúdo");
    writeFileSync(join(docs, "luz.pdf"), file);
    const got = await fetchDocument(hub, "Documentos/luz.pdf");
    assert.ok(got.bytes.equals(file));
    offerDocuments({ bytes: async () => file } as unknown as Documents);
    const id = "aaaaaaaaaaaa";
    for (const [made, name] of [[{}, "meu.pdf"], [undefined, "de fora.pdf"]] as const) {
      const kept: Kept = { id, name, mimeType: "application/pdf", size: file.length, ...(made && { made }) };
      assert.deepEqual(await saveDocument(hub, () => kept, `${name} [${id}]`, `Documentos/Novos/${name}`), { created: `Documentos/Novos/${name}` });
      assert.ok(readFileSync(join(docs, "Novos", name)).equals(file));
      assert.equal(existsSync(`${join(docs, "Novos", name)}:Zone.Identifier`), !made);
    }
    offerDocuments(undefined);
  });
  test("não segue uma junção para fora da pasta, nem aceita nomes especiais do Windows", async () => {
    execFileSync("cmd", ["/c", "mklink", "/J", join(docs, "saida"), home]);
    for (const path of ["Documentos/saida/agente/autorizado.json", "Documentos/../agente/autorizado.json", "Documentos/luz ação.txt::$DATA", "Documentos/con.txt", "C:/Windows/win.ini"]) {
      await assert.rejects(act("read", { path }), /não é válido|não a sigo|pasta autorizada/, path);
    }
    execFileSync("cmd", ["/c", "rmdir", join(docs, "saida")]);
  });
  test("manda para a Reciclagem", async () => {
    await act("write", { path: "Documentos/astro-teste-reciclar.txt", content: "teste" });
    await act("recycle", { path: "Documentos/astro-teste-reciclar.txt" });
    assert.ok(!existsSync(join(docs, "astro-teste-reciclar.txt")));
    const names = powershell("-Command", "(New-Object -ComObject Shell.Application).NameSpace(10).Items() | ForEach-Object { $_.Name }");
    assert.match(names, /astro-teste-reciclar/);
    // Só o ficheiro deste teste sai da Reciclagem: o conteúdo ($R) e a ficha ($I).
    powershell("-Command", "(New-Object -ComObject Shell.Application).NameSpace(10).Items() | Where-Object { $_.Name -like 'astro-teste-reciclar*' } | ForEach-Object { $um = $_.Path; if ((Split-Path $um -Leaf) -like '$R*.txt') { Remove-Item -LiteralPath $um, (Join-Path (Split-Path $um) ((Split-Path $um -Leaf) -replace '^\\$R', '$I')) } }");
  });
  test("corre uma tarefa e diz quando ela falha", async () => {
    assert.equal((await act("run", { target: "dizer ola" }))["output"], "olá da tarefa");
    await assert.rejects(act("run", { target: "Falhar" }), /A tarefa falhou/);
  });
  test("abre a pasta, e não um programa ao lado com o mesmo nome", async () => {
    mkdirSync(join(docs, "Fotos"));
    writeFileSync(join(docs, "Fotos.cmd"), `@echo sim> "${join(home, "correu.txt")}"\r\n`);
    await act("open", { target: "Documentos/Fotos" });
    await new Promise((ok) => setTimeout(ok, 3000));
    assert.ok(!existsSync(join(home, "correu.txt")));
  });
  test("abre e fecha a Calculadora", async (t) => {
    if (!(await act("status"))["apps"].length) return t.skip("sem Calculadora");
    await act("open", { target: "calculadora" });
    let open: string[] = [];
    for (let i = 0; i < 30 && !open.length; i++) {
      await new Promise((ok) => setTimeout(ok, 500));
      open = (await act("status"))["open_apps"];
    }
    assert.deepEqual(open, ["Calculadora"]);
    // A Calculadora é da Store: minimizada, reconhece-se de outra maneira.
    for (const place of ["minimize", "restore", "left", "right", "maximize", "minimize", "front"]) {
      const target = "Calculadora";
      const { undo: _, ...done } = await act("window", { target, place });
      assert.deepEqual(done, { window: target, place, confirmed: true });
    }
    // Desfazer, da última para a primeira, passa por minimizada, cheia e encostada.
    const steps = [];
    for (const place of ["left", "maximize", "minimize"]) steps.push((await act("window", { target: "Calculadora", place }))["undo"]);
    for (const undo of steps.reverse()) assert.deepEqual(await act("window", { place: "undo", undo }), { restored: true });
    await assert.rejects(act("window", { place: "undo", undo: steps[0] }), /Já não sei/);
    await assert.rejects(act("window", { target: "Calculadora", place: "monitor", monitor: 16 }), /só tem/);
    await assert.rejects(act("app_volume", { target: "Calculadora", volume: 40 }), /não está usando o som/);
    assert.equal((await act("close", { target: "Calculadora" }))["closed"], true);
  });
  test("muda o volume, e volta a pô-lo como estava", async (t) => {
    const { volume } = await act("status");
    if (volume === null) return t.skip("sem saída de som");
    const other = volume > 50 ? volume - 7 : volume + 7;
    try {
      assert.deepEqual(await act("sound", { volume: other }), { volume: other, before: volume });
    } finally {
      await act("sound", { volume });
    }
    assert.equal((await act("status"))["volume"], volume);
  });
  test("diz o que está a tocar, mesmo que não seja nada", async () => {
    const { media } = await act("playing");
    assert.ok(Array.isArray(media));
    for (const one of media) assert.ok(one.app && one.title && typeof one.playing === "boolean", JSON.stringify(one));
    // Para se comparar à mão com o que o Windows mostra ao lado do volume.
    console.log(`${media.length} a tocar ou em pausa`);
  });
  // Troca o que está copiado neste PC, por isso só corre a pedido.
  test("lê o que foi copiado, menos o que um gestor de senhas marcou", { skip: !process.env["ASTRO_COPIAR"] && "precisa de ASTRO_COPIAR=1" }, async () => {
    const copy = (more = "") => powershell("-Command", `Add-Type -AssemblyName System.Windows.Forms; $d = New-Object Windows.Forms.DataObject; $d.SetText('ol' + [char]0xe1); ${more} [Windows.Forms.Clipboard]::SetDataObject($d, $true)`);
    copy();
    assert.deepEqual(await act("clipboard"), { cut: false, text: "olá" });
    for (const name of ["ExcludeClipboardContentFromMonitorProcessing", "CanIncludeInClipboardHistory"]) {
      copy(`$d.SetData('${name}', (New-Object IO.MemoryStream (, [byte[]](0, 0, 0, 0))));`);
      await assert.rejects(act("clipboard"), /secreto/, name);
    }
    powershell("-Command", "Add-Type -AssemblyName System.Windows.Forms; [Windows.Forms.Clipboard]::Clear()");
    await assert.rejects(act("clipboard"), /nada copiado/);
  });
  test("diz o que gasta o processador, a memória e o disco", async () => {
    const health = await act("health");
    assert.equal(health["note"], undefined);
    for (const name of ["cpu_percent", "memory_percent", "disk_busy_percent"]) assert.ok(health[name] >= 0 && health[name] <= 100, `${name}: ${health[name]}`);
    assert.ok(health["disks"].some(({ drive, free_gb, total_gb }: any) => /^[A-Z]:$/.test(drive) && free_gb >= 0 && total_gb > 32));
    assert.ok(health["top_memory"].length && health["top_memory"][0].gb >= health["top_memory"].at(-1).gb);
    assert.ok(Array.isArray(health["top_cpu"]));
    const started = Date.now();
    const vitals = await act("vitals");
    assert.deepEqual([typeof vitals["memory_percent"], vitals["cpu_percent"]], ["number", undefined]);
    assert.ok(Date.now() - started < 10_000, "não pode prender o agente");
    // Para se comparar à mão com o Gestor de Tarefas.
    console.log(JSON.stringify(health));
  });
  test("vê os aparelhos da rede de casa, e só dessa, sem deixar de receber ordens", async (t) => {
    const file = join(base, "autorizado.json");
    const list = JSON.parse(readFileSync(file, "utf8"));
    await assert.rejects(act("network", { start: true }), /qual é a rede de casa/);
    writeFileSync(file, JSON.stringify({ ...list, casa: "02:00:00:00:00:01" }));
    assert.deepEqual(await look({ call: act }), { home: false }, "noutra rede não olha para ninguém");
    if (!/Pronto/.test(powershell("-File", AGENT, "-RedeDeCasa", "-SemJanela", "-Base", base))) return t.skip("sem uma rede com router");
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).pastas, list.pastas, "o resto da lista fica como estava");
    const started = Date.now();
    const looking = look({ call: act });
    await new Promise((ok) => setTimeout(ok, 500));
    const asked = Date.now();
    await act("vitals");
    assert.ok(Date.now() - asked < 8000, "o agente não pode ficar preso");
    const seen = await looking as { home: boolean; devices: Array<Record<string, string>>; router?: { internet: boolean; up_seconds?: number } };
    assert.equal(seen.home, true);
    assert.deepEqual(seen.devices.flatMap(({ role }) => role ?? []).sort(), ["pc", "router"]);
    for (const { mac, ip } of seen.devices) assert.ok(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(mac!) && /^[\d.]+$/.test(ip!), JSON.stringify(seen));
    const network = new Network(join(home, "rede.json"), "Europe/Lisbon");
    assert.ok(network.learn(seen));
    console.log(`${Date.now() - started} ms, ${seen.devices.length} aparelhos`);
    writeFileSync(file, JSON.stringify(list));
  });
  test("a ilha segue a conversa enquanto o agente trabalha, sem cair", async () => {
    const until = async (v: string) => { for (let i = 0; i < 100 && !seen.includes(v); i++) await new Promise((ok) => setTimeout(ok, 100)); assert.ok(seen.includes(v), readFileSync(join(base, "registo.txt"), "utf8")); };
    const work = act("health");
    for (const shown of [{ mode: "hearing", text: "Ouvindo…" }, { mode: "thinking", text: "“Teste”" }, { mode: "speaking", text: "Teste do ASTRO: ação e coração." }, { mode: "", text: "" }] as const) {
      island.show(shown);
      await until(island.view.v);
    }
    await work;
    assert.doesNotMatch(readFileSync(join(base, "registo.txt"), "utf8"), /ilha/);
  });

  test("o ASTRO flutua por cima, sem tirar o foco, e os atalhos só chegam ao ASTRO", async () => {
    const log = () => readFileSync(join(base, "registo.txt"), "utf8");
    const until = async (what: string, ready: () => boolean) => {
      for (let i = 0; i < 100; i++) { if (ready()) return; await new Promise((ok) => setTimeout(ok, 100)); }
      assert.fail(`${what}: ${JSON.stringify({ page, pressed })} ${log().split("\n").slice(-6).join("\n")}`);
    };
    /** O Windows visto de fora do agente. */
    const see = (more = "") => JSON.parse(powershell("-Command", `${LOOK}$h = [Ver]::Chamada('${TITLE}'); ${more} $c = New-Object Ver+Caixa; $null = [Ver]::GetWindowRect($h, [ref]$c); ConvertTo-Json -Compress @{ cima = ([Ver]::GetWindowLong($h, -20) -band 8) -ne 0; guardada = [Ver]::IsIconic($h); frente = [Ver]::Frente(); caixa = @($c.E, $c.C, $c.D, $c.B); doAgente = [Ver]::De(${agent.pid}) }`)) as { cima: boolean; guardada: boolean; frente: string; caixa: number[]; doAgente: number };
    const press = (code: number) => void powershell("-Command", `${LOOK}[Ver]::Carregar(${code})`);
    const fresh = async () => { const since = Date.now() + 500; await until("a página não responde", () => page !== undefined && page.at > since); return page!; };

    const note = async (what: string) => { const p = await fresh(); console.log(`PASSO ${what}: à frente "${see().frente}", página ${p.focused}`); };
    assert.match(log(), /parar \(A\)/, "uma letra sozinha nunca é um atalho");
    assert.deepEqual((await act("status"))["shortcuts"], { janela: "Ctrl+Alt+Shift+F6", compacta: "Ctrl+Alt+Shift+F7", falar: "Ctrl+Alt+Shift+F8" });

    // Sem janela aberta, abre a que arranca com o Windows.
    assert.deepEqual(await act("float", { mode: "talk" }), { floating: "talk", before: "off" });
    const talk = await fresh();
    await note("aberta");
    assert.ok(talk.height > 400 && talk.width > 300 && talk.width < 600, JSON.stringify(talk));
    assert.deepEqual([see().cima, see().guardada], [true, false]);

    assert.deepEqual(await act("float", { mode: "off" }), { floating: "off", before: "talk" });
    assert.deepEqual([see().cima, see().guardada], [false, true]);
    await note("guardada");
    const alone = see().doAgente;
    island.show({ mode: "speaking", text: "Teste do ASTRO." });
    await until("a ilha não viu", () => seen.includes(island.view.v));
    await new Promise((ok) => setTimeout(ok, 1000));
    assert.ok(see().doAgente > alone, "com a janela guardada, a ilha aparece");

    assert.deepEqual(await act("float", { mode: "compact" }), { floating: "compact", before: "off" });
    const small = await fresh();
    await note("compacta");
    console.log(`conversa ${talk.width}x${talk.height}, compacta ${small.width}x${small.height}`);
    assert.ok(small.height < 240 && small.width < 600, JSON.stringify(small));
    assert.equal(small.focused, false, "tirou o foco a quem estava a escrever");
    island.show({ mode: "speaking", text: "Outra frase." });
    await until("a ilha não viu", () => seen.includes(island.view.v));
    await new Promise((ok) => setTimeout(ok, 1500));
    assert.equal(see().doAgente, alone, "duas coisas a dizer o mesmo");
    island.show({ mode: "", text: "" });

    // A pessoa arrasta-a, e é ali que volta a aparecer.
    see("$null = [Ver]::SetWindowPos($h, [IntPtr]::Zero, 120, 140, 0, 0, 0x0015);");
    const put = see().caixa;
    await act("float", { mode: "off" });
    await act("float", { mode: "compact" });
    see().caixa.forEach((side, i) => assert.ok(Math.abs(side - put[i]!) <= 2, `${see().caixa} em vez de ${put}`));

    await note("arrastada");
    press(0x76);
    await until("a tecla não a fez crescer", () => page!.height > 400);
    await note("tecla");
    press(0x75); await new Promise((ok) => setTimeout(ok, 1500)); await note("tecla: guardar");
    press(0x75); await new Promise((ok) => setTimeout(ok, 1500)); await note("tecla: trazer");
    assert.equal(see().frente, TITLE, "a conversa não veio para a frente");
    await until("a conversa não ficou pronta a escrever", () => page!.focused);
    press(0x77);
    await until("a tecla de falar não chegou", () => pressed.length > 0);
    press(0x75);
    await until("a tecla não a guardou", () => see().guardada);
    press(0x75);
    await until("a tecla não a trouxe", () => !see().guardada && see().cima);
    assert.deepEqual(pressed, ["talk"]);
    await assert.rejects(act("float", { mode: "outro" }), /tamanho/);
    await act("float", { mode: "off" });
    assert.doesNotMatch(log(), /ilha/);
  });

  test("cria uma pasta, e só a tira se ainda estiver vazia", async () => {
    assert.deepEqual(await act("folder", { path: "Documentos/Férias/Açores" }), { created: "Documentos/Férias/Açores" });
    await assert.rejects(act("folder", { path: "Documentos/Férias" }), /Já existe/);
    await assert.rejects(act("folder", { path: "Documentos/Férias", remove: true }), /já não está vazia/);
    await act("folder", { path: "Documentos/Férias/Açores", remove: true });
    assert.ok(existsSync(join(docs, "Férias")) && !existsSync(join(docs, "Férias", "Açores")));
    await assert.rejects(act("folder", { path: "Documentos", remove: true }), /não se apaga/);
  });

  test("a ilha aparece ao centro, em cima, deixa passar os cliques e desaparece", () => {
    const shots = process.env["ASTRO_SHOTS"];
    const folder = shots ? resolve(shots) : join(home, "ilha");
    mkdirSync(folder, { recursive: true });
    const { estados, escondida } = JSON.parse(powershell("-File", AGENT, "-VerIlha", "-Imagens", folder).trim().split("\n").at(-1)!) as { estados: any[]; escondida: boolean };
    assert.equal(estados.length, 5);
    for (const one of estados) {
      assert.deepEqual([one.visivel, one.ativa, one.solta, one.topo], [true, false, true, 0], JSON.stringify(one));
      assert.ok(Math.abs(one.desvio) <= 1 && one.largura > 120 && one.largura < 600 && one.altura >= 100 && one.altura < 130 && one.canto < 200, JSON.stringify(one));
    }
    assert.ok(escondida);
    assert.ok(existsSync(join(folder, "ilha-3-speaking.png")));
  });

  test("arruma as Transferências sem substituir nada nem mexer no que é recente", () => {
    const folder = join(home, "transf");
    mkdirSync(join(folder, "Imagens"), { recursive: true });
    for (const name of ["a.pdf", "b.jpg", "novo.pdf", "x.estranho"]) writeFileSync(join(folder, name), name);
    writeFileSync(join(folder, "Imagens", "b.jpg"), "outra");
    powershell("-Command", `Get-ChildItem -LiteralPath '${folder}' -File | Where-Object Name -ne 'novo.pdf' | ForEach-Object { $_.LastWriteTime = (Get-Date).AddHours(-1) }`);
    assert.match(powershell("-File", TIDY, "-Pasta", folder), /^1 arquivos/);
    assert.ok(existsSync(join(folder, "Documentos", "a.pdf")) && existsSync(join(folder, "b.jpg")) && existsSync(join(folder, "novo.pdf")));
    assert.equal(readFileSync(join(folder, "Imagens", "b.jpg"), "utf8"), "outra");
  });
});
