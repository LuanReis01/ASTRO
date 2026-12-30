export interface Settled {
  /** O título, tal como ficou na proposta. */
  readonly title: string;
  readonly status: "done" | "rejected";
  /** Como acabou, para dizer ao dono. */
  readonly outcome: string;
}

/**
 * Propostas que acabaram fora do ASTRO: já feitas, ou postas de parte depois de vistas.
 * Quem junta uma melhoria, ou decide não a fazer, acrescenta-a aqui, e o ASTRO sabe-o na atualização seguinte.
 */
export const SETTLED: readonly Settled[] = [
  { title: "ASTRO percebe o que você sempre pede e se oferece para fazer sozinho", status: "done", outcome: "já faço isso: reparo nos pedidos que você repete e ofereço uma rotina ou uma tarefa." },
  { title: "Lembranças com prazo de validade e origem", status: "done", outcome: "já faço isso: cada lembrança tem origem e data, e prazo quando você o diz." },
  { title: "Testar a versão nova da peça de voz (sherpa-onnx 2.0.4)", status: "rejected", outcome: "foi testada e não compensa: a voz que uso não passa por essa peça, e a versão nova estraga as vozes de reserva." },
  { title: "Cadastrar, reconhecer novos aparelhos e ver gravações de câmeras", status: "done", outcome: "os aparelhos novos do Smart Life entram sozinhos, e a imagem de agora das câmeras do Smart Life se vê na página, em Dispositivos, no botão Ver agora. Câmeras de outras marcas, como a Xiaomi, e gravações antigas ainda não dá para ver." },
];
