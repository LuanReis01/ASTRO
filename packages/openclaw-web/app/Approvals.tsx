import { PinForm } from "./PinForm.tsx";
import type { Approval, Store } from "./store.ts";
import { details, titleOf } from "./words.ts";

/** O pedido por inteiro, com nomes que se percebem. */
export const Details = ({ description }: { description: string }) => (
  <dl>
    {details(description).map(([name, value]) => (
      <div key={name}>
        {name && <dt>{name}</dt>}
        <dd>{value}</dd>
      </div>
    ))}
  </dl>
);

export function Approvals({ approvals, store, pin }: { approvals: readonly Approval[]; store: Store; pin: boolean }) {
  return approvals.map(({ id, title, description, toolName, level, answering }) => (
    <section key={id} className="approval" role="alertdialog" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{titleOf(toolName, description) ?? title}</h2>
      <Details description={description} />
      {toolName && <p className="quiet">Ferramenta: {toolName}</p>}
      {level === 3
        ? <PinForm store={store} exists={pin} action="Autorizar uma vez" onPin={(typed) => store.authorize(id, typed)} onRefuse={() => void store.answer(id, "deny")} />
        : (
          <div className="choices">
            <button disabled={answering} onClick={() => void store.answer(id, "deny")}>Recusar</button>
            <button className="primary" disabled={answering} onClick={() => void store.answer(id, "allow-once")}>Autorizar uma vez</button>
          </div>
        )}
    </section>
  ));
}
