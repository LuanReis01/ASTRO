import { connect, createServer, type AddressInfo, type Socket } from "node:net";

/** Uma linha até ao Gateway que se pode cortar, como a rede do telemóvel. */
export async function startLine(target: number) {
  const open = new Set<Socket>();
  let cut = false;
  const server = createServer((near) => {
    if (cut) return near.destroy();
    const far = connect(target, "127.0.0.1");
    for (const [a, b] of [[near, far], [far, near]] as const) {
      open.add(a);
      a.pipe(b);
      a.on("error", () => {}).on("close", () => { open.delete(a); b.destroy(); });
    }
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const drop = () => { for (const socket of open) socket.destroy(); };
  return {
    port: (server.address() as AddressInfo).port,
    cut: () => { cut = true; drop(); },
    restore: () => { cut = false; },
    /** As ligações abertas deixam de passar dados, sem se fecharem, como quando o telemóvel muda de rede. As novas funcionam. */
    freeze: () => { for (const socket of open) { socket.unpipe(); socket.pause(); } },
    stop: () => new Promise<void>((ok) => { drop(); server.close(() => ok()); }),
  };
}
