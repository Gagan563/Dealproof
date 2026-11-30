import React from "react";
export const demoSteps = [
  { role: "retailer", kind: "order", title: "Retailer correction", phrase: "Dolo ke das strips bhejo… nahi, barah." },
  { role: "retailer", kind: "strength", title: "Clarify strength after reviewing", phrase: "six fifty" },
  { role: "packer", kind: "packing", title: "Pack eight of twelve after opening the order", phrase: "Dolo 650, aath strips pack kiye, chaar short." },
  { role: "admin", title: "Generate the packed-only invoice, then dispatch." },
  { role: "receiver", kind: "receipt", title: "Report two missing after opening the dispatched order", phrase: "Dolo 650, do strips missing." },
];
export default function DemoGuide({ role, onLoad, busy }) {
  return <details className="panel demo-guide"><summary>Guided Hinglish demo · unrehearsed</summary>
    <ol>{demoSteps.map((step, index) => <li key={step.title}>
      <strong>{index + 1}. {step.title}</strong>
      {step.phrase && <><p>{step.phrase}</p>
        <button type="button" disabled={busy || role !== step.role} onClick={() => onLoad(step)}>
          Load sample phrase
        </button></>}
    </li>)}</ol>
    <p>Use one order throughout. Review and explicitly confirm each action. Loaded text is labeled sample phrase.</p>
  </details>;
}
