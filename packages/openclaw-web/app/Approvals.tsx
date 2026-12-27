import type { Approval } from "./store.ts";
import { APPROVALS, details } from "./words.ts";

export function Approvals({ approvals, onAnswer }: {
  approvals: readonly Approval[];
  onAnswer: (id: string, decision: "allow-once" | "deny") => void;
}) {
  return approvals.map(({ id, title, description, toolName, answering }) => (
    <section key={id} className="approval" role="alertdialog" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{APPROVALS[toolName ?? ""] ?? title}</h2>
      <dl>
        {details(description).map(([name, value]) => (
          <div key={name}>
            {name && <dt>{name}</dt>}
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {toolName && <p className="quiet">Ferramenta: {toolName}</p>}
      <div className="choices">
        <button disabled={answering} onClick={() => onAnswer(id, "deny")}>Recusar</button>
        <button className="primary" disabled={answering} onClick={() => onAnswer(id, "allow-once")}>Autorizar uma vez</button>
      </div>
    </section>
  ));
}
