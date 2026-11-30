import React, { useState } from "react";
import {
  sumMinorUnits,
  formatMoney,
  parseRupees,
  rupeesText,
} from "../../shared/money.js";
export function orderReference(id, knownIds = []) {
  const body = id.replace(/^DP-/i, "");
  let length = 8;
  while (
    length < body.length &&
    knownIds.some(
      (other) =>
        other !== id &&
        other.replace(/^DP-/i, "").slice(0, length).toLowerCase() ===
          body.slice(0, length).toLowerCase(),
    )
  )
    length++;
  return `PO-${body.slice(0, length).toUpperCase()}`;
}
export function istDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "—"
    : new Intl.DateTimeFormat("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      }).format(date) + " IST";
}
export function proposalTotals(order, proposal) {
  if (
    proposal.length !== order.items.length ||
    proposal.some(
      (line) =>
        !Number.isInteger(line.quantity) ||
        line.quantity < 0 ||
        line.quantity > 1000000 ||
        !Number.isInteger(line.price_paise) ||
        line.price_paise < 0 ||
        line.price_paise > 100000000,
    )
  )
    return null;
  try {
    const subtotal = sumMinorUnits(proposal, "quantity"),
      tax = order.tax_paise ?? 0;
    const requested = sumMinorUnits(
      order.history?.[0]?.snapshot.items ?? order.items,
      "requested",
    );
    if (!Number.isSafeInteger(subtotal + tax)) return null;
    return {
      requested,
      subtotal,
      tax,
      total: subtotal + tax,
      unavailable: order.items.filter(
        (item) =>
          (proposal.find((line) => line.product_id === item.product_id)
            ?.quantity ?? 0) < item.requested,
      ).length,
    };
  } catch {
    return null;
  }
}
export function RupeeInput({ value, onChange, label, disabled }) {
  const [text, setText] = useState(rupeesText(value));
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      value={text}
      disabled={disabled}
      aria-invalid={parseRupees(text) === null}
      onChange={(event) => {
        setText(event.target.value);
        onChange(parseRupees(event.target.value));
      }}
      onBlur={() => {
        const parsed = parseRupees(text);
        if (parsed !== null) setText(rupeesText(parsed));
      }}
    />
  );
}
export default function PurchaseOrderLedger({
  order,
  proposal,
  availability,
  onChange,
  t,
  editable = false,
  disabled = false,
}) {
  const totals = proposalTotals(order, proposal);
  const headings = [
    "medicine_name",
    "strength_pack",
    "sku",
    "requested",
    "available",
    "confirm_quantity",
    "shortage",
    "unit_price_rupees",
    "line_payable",
  ];
  return (
    <div className="purchase-ledger">
      <div
        className="purchase-ledger-grid"
        role="table"
        aria-label={t("purchase_order")}
      >
        <div className="purchase-ledger-head" role="row">
          {headings.map((key) => (
            <div role="columnheader" key={key}>
              {t(key)}
            </div>
          ))}
        </div>
        {order.items.map((item) => {
          const line = proposal.find((p) => p.product_id === item.product_id),
            available =
              availability === null
                ? null
                : availability
                    .filter((row) => row.product_id === item.product_id)
                    .reduce((n, row) => n + row.available, 0) +
                  (["awaiting_acceptance", "confirmed"].includes(order.status)
                    ? item.proposed
                    : 0);
          const shortage = Number.isInteger(line?.quantity)
            ? Math.max(0, item.requested - line.quantity)
            : null;
          const quantityWarning =
            editable &&
            line &&
            (line.quantity > item.requested ||
              (available !== null && line.quantity > available));
          const cells = [
            item.name,
            <>
              {item.strength || "—"}
              <small>{item.pack_size}</small>
            </>,
            <>
              {item.sku}
              <small>{item.product_id}</small>
            </>,
            `${item.requested} ${item.unit}`,
            available === null
              ? editable
                ? t("stock_loading")
                : "—"
              : `${available} ${item.unit}`,
            editable ? (
              <input
                aria-label={`${t("confirm_quantity")} · ${item.name} ${item.strength}`}
                type="number"
                min="0"
                max={Math.min(item.requested, available ?? item.requested)}
                step="1"
                disabled={disabled || available === null}
                value={line?.quantity ?? ""}
                aria-invalid={
                  quantityWarning || !Number.isInteger(line?.quantity)
                }
                onChange={(event) =>
                  onChange(item.product_id, {
                    quantity:
                      event.target.value === ""
                        ? null
                        : Number(event.target.value),
                  })
                }
              />
            ) : (
              `${line?.quantity ?? item.proposed} ${item.unit}`
            ),
            shortage === null ? "—" : `${shortage} ${item.unit}`,
            editable ? (
              <div className="rupee-input">
                <span aria-hidden="true">₹</span>
                <RupeeInput
                  value={line.price_paise}
                  label={`${t("unit_price_rupees")} · ${item.name} ${item.strength}`}
                  disabled={disabled}
                  onChange={(value) =>
                    onChange(item.product_id, { price_paise: value })
                  }
                />
              </div>
            ) : (
              formatMoney(line?.price_paise ?? item.price_paise)
            ),
            line &&
            Number.isInteger(line.quantity) &&
            Number.isInteger(line.price_paise)
              ? formatMoney(line.quantity * line.price_paise)
              : "—",
          ];
          return (
            <div
              className="purchase-ledger-row"
              role="row"
              key={item.product_id}
            >
              {cells.map((cell, index) => (
                <div
                  role="cell"
                  data-label={t(headings[index])}
                  key={headings[index]}
                >
                  {cell}
                </div>
              ))}
              {quantityWarning && (
                <p className="ledger-warning" role="alert">
                  {t("quantity_stock_warning")}
                </p>
              )}
            </div>
          );
        })}
      </div>
      {totals ? (
        <dl className="purchase-totals">
          <div>
            <dt>{t("requested_estimate")}</dt>
            <dd>{formatMoney(totals.requested)}</dd>
          </div>
          <div>
            <dt>{t("confirmed_subtotal")}</dt>
            <dd>{formatMoney(totals.subtotal)}</dd>
          </div>
          <div>
            <dt>{t("tax")}</dt>
            <dd>{formatMoney(totals.tax)}</dd>
          </div>
          <div>
            <dt>{t("unavailable_items")}</dt>
            <dd>{totals.unavailable}</dd>
          </div>
          <div className="purchase-total">
            <dt>
              {t(
                editable
                  ? "proposed_payable"
                  : order.status === "awaiting_distributor"
                    ? "requested_estimate"
                    : order.status === "awaiting_acceptance"
                      ? "proposed_payable"
                      : "agreed_payable",
              )}
            </dt>
            <dd>{formatMoney(totals.total)}</dd>
          </div>
        </dl>
      ) : (
        <p role="alert">{t("invalid_proposal")}</p>
      )}
      <p className="muted">
        {t(
          editable ||
            order.status === "awaiting_distributor" ||
            order.status === "awaiting_acceptance"
            ? "proposal_estimate_notice"
            : "payable_not_paid",
        )}
      </p>
    </div>
  );
}
