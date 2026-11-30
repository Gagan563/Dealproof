import React, { useEffect, useState } from "react";

const stages = ["requested", "reserved", "packed", "billed", "received"];
const money = value => value === null ? "Pending" :
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(value / 100);
export default function Ledger({ api, orderId }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api(orderId ? `/orders/${orderId}/ledger` : "/ledger", undefined, controller.signal)
      .then(setData).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [orderId]);
  return <section className="panel">
    <h1>Gap ledger</h1>
    <p>Illustrative amounts. Pending stages show no attributed gap. Reserved shows the recorded order-line count, including cancelled history. Packing gaps use the original reservation event.</p>
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p>Loading ledger…</p>}
    {data?.summary && <>
      <h2>Organization summary by SKU</h2>
      <div className="table-wrap"><table><thead><tr>
        <th>Product / unit</th>{stages.map(stage => <th key={stage}>{stage}</th>)}<th>Attributed gaps</th>
      </tr></thead><tbody>{data.summary.map(row => <tr key={row.product_id + row.unit}>
        <td>{row.name} {row.strength} / {row.unit}<br />{row.pending_receipts} pending receipts</td>
        {stages.map(stage => <td key={stage}>{row.quantities[stage]}<br />{money(row.amounts[stage])}</td>)}
        <td>{Object.entries(row.gaps).map(([stage, quantity]) => <p key={stage}>
          {stage.replaceAll("_", " ")} · {quantity} {row.unit} · {money(row.gap_amounts[stage])}
          {row.pending_gaps[stage] > 0 && ` · ${row.pending_gaps[stage]} pending`}
        </p>)}</td>
      </tr>)}</tbody></table></div>
    </>}
    {data?.lines.length === 0 && <p>No order records.</p>}
    {data?.lines.map(line => <article className="ledger-line" key={line.order_id + line.product_id}>
      <h2>{line.name} {line.strength} · {line.unit}</h2>
      {!orderId && <p>Order {line.order_id} · {line.status}</p>}
      <div className="table-wrap"><table><thead><tr>{stages.map(stage => <th key={stage}>{stage}</th>)}</tr></thead>
        <tbody><tr>{stages.map(stage => <td key={stage}>{line[stage] ?? "Pending"}<br />{money(line.amounts[stage])}</td>)}</tr></tbody></table></div>
      <dl>{Object.entries(line.gaps).map(([stage, quantity]) => <div key={stage}>
        <dt>{stage.replaceAll("_", " ")}</dt>
        <dd>{quantity === null ? "Pending or evidence unavailable" : `${quantity} ${line.unit}`} · {money(line.gap_amounts[stage])}</dd>
      </div>)}</dl>
      <p>Excluded from packed value · {money(line.excluded_paise)}</p>
      {line.chain_status !== "intact" && <p>Original reservation evidence unavailable. Verify the voice receipt.</p>}
    </article>)}
  </section>;
}
