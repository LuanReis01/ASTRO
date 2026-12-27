import type { GatewayBrowserDeviceIdentity, GatewayBrowserDeviceTokenRecord } from "@openclaw/gateway-client/browser";

/** O que identifica este navegador. A chave privada não se consegue ler, nem por código desta página. */
interface Device {
  readonly keys: CryptoKeyPair;
  readonly deviceId: string;
  readonly publicKey: string;
  readonly token?: GatewayBrowserDeviceTokenRecord;
}

const STORE = "device";
const SLOT = "this";

export const toBase64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

const settle = <T>(request: IDBRequest<T>) =>
  new Promise<T>((ok, fail) => {
    request.onsuccess = () => ok(request.result);
    request.onerror = () => fail(request.error);
  });

async function inStore<T>(work: (store: IDBObjectStore) => Promise<T>): Promise<T> {
  const open = indexedDB.open("astro", 1);
  open.onupgradeneeded = () => open.result.createObjectStore(STORE);
  const db = await settle(open);
  try {
    const tx = db.transaction(STORE, "readwrite");
    const done = new Promise<void>((ok, fail) => {
      tx.oncomplete = () => ok();
      tx.onabort = () => fail(tx.error);
    });
    const result = await work(tx.objectStore(STORE));
    await done;
    return result;
  } finally {
    db.close();
  }
}

const read = (store: IDBObjectStore) => settle<Device | undefined>(store.get(SLOT));

async function create(): Promise<Device> {
  const keys = await crypto.subtle.generateKey("Ed25519", false, ["sign", "verify"]) as CryptoKeyPair;
  const raw = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", raw));
  return { keys, deviceId: Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join(""), publicKey: toBase64Url(raw) };
}

export async function loadDevice(): Promise<Device> {
  const known = await inStore(read);
  if (known) return known;
  const fresh = await create();
  // Dois separadores abertos ao mesmo tempo ficam com a mesma identidade: ganha o primeiro.
  return inStore(async (store) => {
    const first = await read(store);
    if (!first) await settle(store.put(fresh, SLOT));
    return first ?? fresh;
  });
}

export async function saveToken(token: GatewayBrowserDeviceTokenRecord | undefined): Promise<void> {
  await inStore(async (store) => {
    const device = await read(store);
    if (!device) return;
    const { token: _, ...rest } = device;
    await settle(store.put(token ? { ...rest, token } : rest, SLOT));
  });
}

export const asIdentity = ({ keys, deviceId, publicKey }: Device): GatewayBrowserDeviceIdentity => ({
  deviceId,
  publicKey,
  sign: async (payload) =>
    toBase64Url(new Uint8Array(await crypto.subtle.sign("Ed25519", keys.privateKey, new TextEncoder().encode(payload)))),
});
