import { useState, type FormEvent } from "react";
import type { Store } from "./store.ts";

export const PinField = ({ name, label }: { name: string; label: string }) => (
  <label>{label}<input name={name} type="password" inputMode="numeric" pattern="[0-9]{6}" title="6 números" maxLength={6} required autoComplete="off" /></label>
);

/** Pede o PIN para uma ação. Se ainda não houver, cria-o ali mesmo e segue com a ação. */
export function PinForm({ store, exists, action, refuse = "Recusar", onPin, onRefuse }: {
  store: Store;
  exists: boolean;
  action: string;
  refuse?: string;
  /** Devolve o que correu mal, se correu. */
  onPin: (pin: string) => Promise<string | undefined>;
  onRefuse?: () => void;
}) {
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const pin = String(data.get("pin"));
    if (!exists && pin !== data.get("again")) return setProblem("Os dois PINs não são iguais.");
    setBusy(true);
    setProblem(undefined);
    const found = (exists ? undefined : await store.setPin(pin)) ?? await onPin(pin);
    setBusy(false);
    setProblem(found);
    form.reset();
  };
  return (
    <form className="pin" onSubmit={(event) => void submit(event)}>
      {!exists && <p>Crie um PIN de 6 números. Daqui em diante, ele protege as ações mais sérias.</p>}
      <PinField name="pin" label={exists ? "PIN" : "PIN novo"} />
      {!exists && <PinField name="again" label="Repita o PIN" />}
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="choices">
        {onRefuse && <button type="button" disabled={busy} onClick={onRefuse}>{refuse}</button>}
        <button className="primary" disabled={busy}>{action}</button>
      </div>
    </form>
  );
}
