import DemoGuide from "./DemoGuide.jsx";
import Ledger from "./Ledger.jsx";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { io } from "socket.io-client";
import "./style.css";
import VoiceField from "./VoiceField.jsx";
const correctionExample = "Dolo ke das strips bhejo… nahi, barah.";
const money = (n) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(
    (n || 0) / 100,
  );
const short = (id) =>
  id?.startsWith("DP-")
    ? "DP-" + id.slice(3, 11).toUpperCase()
    : id?.slice(0, 8);
const date = (v) => new Date(v).toLocaleString("en-IN");
function StrengthAnswer({ voiceConfig, busy, onAnswer, sample }) {
  const [answer, setAnswer] = useState("");
  useEffect(() => { if (sample) setAnswer(sample.text); }, [sample]);
  return (
    <div>
      <VoiceField
        {...voiceConfig}
        label="Answer with a strength"
        value={answer}
        onChange={setAnswer}
        rows={1}
        maxLength={150}
        placeholder="650 mg"
      />
      {sample && answer === sample.text && <small>Source · sample phrase</small>}
      <button
        type="button"
        className="secondary"
        disabled={busy || !answer.trim()}
        onClick={() => onAnswer(answer)}
      >
        Apply strength answer
      </button>
    </div>
  );
}

function SpokenChanges({ lines, catalog }) {
  const changes = lines.flatMap((line) =>
    (line.corrections ?? []).map((change) => ({ line, change })),
  );
  if (!changes.length) return null;
  return (
    <section className="spoken-changes" aria-label="Changes heard in the order">
      <h3>Changes heard in the order</h3>
      {changes.map(({ line, change }, index) => {
        const product = catalog.find((entry) => entry.id === line.product_id);
        return (
          <article className="spoken-change" key={index}>
            <div>
              <strong>
                {product
                  ? [product.name, product.strength].filter(Boolean).join(" ")
                  : line.product_name}
              </strong>
              <blockquote>“{change.phrase}”</blockquote>
            </div>
            <dl>
              <div>
                <dt>First heard</dt>
                <dd>{change.before ?? "Unclear"}</dd>
              </div>
              <div>
                <dt>Corrected</dt>
                <dd>
                  {change.after} {change.unit}
                  {change.after === 1 ? "" : "s"}
                </dd>
              </div>
            </dl>
            {line.strength_answer && (
              <p>Strength answered by you: “{line.strength_answer}”</p>
            )}
          </article>
        );
      })}
    </section>
  );
}

function LanguageMode({ packs, value, onChange, disabled }) {
  const pack = packs.find((entry) => entry.id === value);
  return (
    <div>
      <label>
        Transcript language mode
        <select
          value={value}
          disabled={disabled || !packs.length}
          onChange={(event) => onChange(event.target.value)}
        >
          {packs.length ? (
            packs.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.displayName} · {entry.readiness} · {entry.fixtureCount} fixtures · {entry.authored ? "Authored" : "Unauthored"}
              </option>
            ))
          ) : (
            <option value={value}>Loading language modes…</option>
          )}
        </select>
      </label>
      {pack && (
        <p className="voice-help">
          <small className="badge">
            {pack.readiness} · {pack.fixtureCount} authored fixtures
          </small>{" "}
          In Wispr Flow, manually select <strong>{pack.wisprSetting}</strong>.
          {!pack.wisprSettingVerified &&
            " This setting has not been verified in a live dictation."}
        </p>
      )}
    </div>
  );
}

function App() {
  const [session, setSession] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem("dealproof-session"));
    } catch {
      return null;
    }
  });
  const [wisprAvailable, setWisprAvailable] = useState(false);
  const [confusables, setConfusables] = useState([]);
  const [demoConfig, setDemoConfig] = useState({ enabled: false });
  const [demoStrength, setDemoStrength] = useState(null);
  useEffect(() => {
    fetch("/api/demo-config").then(r => r.json()).then(setDemoConfig).catch(() => {});
  }, []);
  const [languagePacks, setLanguagePacks] = useState([]);
  const [languageMode, setLanguageMode] = useState("hinglish");
  const [orderSource, setOrderSource] = useState("pasted");
  const [packSource, setPackSource] = useState("pasted");
  const [receiptSource, setReceiptSource] = useState("pasted");
  const [voiceReceipt, setVoiceReceipt] = useState(null);
  const [verifiedReceipt, setVerifiedReceipt] = useState(false);
  const selectedLanguage = languagePacks.find(
    (pack) => pack.id === languageMode,
  );
  const [view, setView] = useState("overview"),
    [error, setError] = useState(""),
    [working, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const [catalog, setCatalog] = useState([]),
    [suppliers, setSuppliers] = useState([]),
    [orders, setOrders] = useState([]),
    [notifications, setNotifications] = useState([]),
    [analytics, setAnalytics] = useState(null),
    [inventory, setInventory] = useState([]),
    [outstanding, setOutstanding] = useState([]);
  const [selected, setSelected] = useState(null),
    [transcript, setTranscript] = useState(""),
    [extraction, setExtraction] = useState(null),
    [lines, setLines] = useState([]),
    [availability, setAvailability] = useState(null),
    [supplier, setSupplier] = useState("w1"),
    [savedAddress, setSavedAddress] = useState(""),
    [addressEdit, setAddressEdit] = useState(null),
    [rememberAddress, setRememberAddress] = useState(false),
    [stockError, setStockError] = useState(""),
    [retryStock, setRetryStock] = useState(0),
    [requestKey, setRequestKey] = useState(() => crypto.randomUUID());
  const [packInputs, setPackInputs] = useState({}),
    [receipt, setReceipt] = useState({}),
    [receiptProposal, setReceiptProposal] = useState(null),
    [unexpected, setUnexpected] = useState(""),
    [notes, setNotes] = useState(""),
    [voice, setVoice] = useState(""),
    [proposal, setProposal] = useState(null),
    [adjustBatch, setAdjustBatch] = useState(""),
    [adjustQty, setAdjustQty] = useState(""),
    [reason, setReason] = useState(""),
    [qr, setQr] = useState(""),
    [camera, setCamera] = useState(false),
    [scanTarget, setScanTarget] = useState("");
  const reviewHeading = useRef(null);
  const focusDemoReview = useRef(false);
  useEffect(() => {
    if (!extraction || !focusDemoReview.current) return;
    focusDemoReview.current = false;
    reviewHeading.current?.focus();
  }, [extraction]);
  const video = useRef(null),
    scanner = useRef(null),
    qrRef = useRef("");
  const user = session?.user,
    retailer = user?.role === "retailer",
    warehouse = ["admin", "packer"].includes(user?.role),
    admin = user?.role === "admin";
  async function api(path, body, signal) {
    const res = await fetch("/api" + path, {
      signal,
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(session ? { Authorization: `Bearer ${session.token}` } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok)
      throw Object.assign(Error(data.error || "Request failed"), {
        status: res.status,
      });
    return data;
  }
  async function demoSignIn(account) {
    const s = await api("/login", { email: account.email, password: account.password });
    sessionStorage.setItem("dealproof-session", JSON.stringify(s));
    setSession(s);
    setSelected(null);
    setView("overview");
  }
  function loadSample(step) {
    setLanguageMode("hinglish");
    if (step.kind === "order") {
      newOrder(step.phrase);
      setOrderSource("sample-phrase");
    } else if (step.kind === "strength") {
      setDemoStrength({ text: step.phrase });
      setView("new");
    } else if (selected && step.kind === "packing") {
      setVoice(step.phrase);
      setPackSource("sample-phrase");
      setProposal(null);
      setView("detail");
    } else if (selected && step.kind === "receipt") {
      setNotes(step.phrase);
      setReceiptSource("sample-phrase");
      setReceiptProposal(null);
      setView("detail");
    } else {
      setError("Open the same demo order before loading this sample phrase.");
    }
  }
  const demoCards = demoConfig.enabled && (
    <div className="demo-cards" aria-label="Demo role sign-in">
      {demoConfig.accounts?.map(account => <button className="secondary" key={account.role}
        disabled={working} onClick={() => task(() => demoSignIn(account))}>
        Sign in as {account.role}
      </button>)}
    </div>
  );
  const [voiceInProgress, setVoiceInProgress] = useState(false);
  const busy = working || voiceInProgress;
  const voiceConfig = {
    token: session?.token,
    wisprAvailable,
    languageMode,
    disabled: working,
    onRecordingChange: setVoiceInProgress,
  };
  useEffect(() => {
    if (!session) return;
    let current = true;
    setSavedAddress("");
    setAddressEdit(null);
    setRememberAddress(false);
    if (retailer)
      api("/delivery-default")
        .then(({ address }) => {
          if (current) setSavedAddress(address);
        })
        .catch(() => {
          if (current)
            setError(
              "Could not load the saved address. Check delivery details before confirming.",
            );
        });
    api("/languages")
      .then((packs) => {
        if (current) setLanguagePacks(packs);
      })
      .catch((error) => {
        if (current) setError(error.message);
      });
    api("/voice")
      .then((result) => {
        if (current) setWisprAvailable(result.wispr_available);
      })
      .catch(() => {
        if (current) setWisprAvailable(false);
      });
    return () => {
      current = false;
    };
  }, [session]);
  async function task(fn) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    const [c, w, o, n, a] = await Promise.all([
      api("/catalog"),
      api("/wholesalers"),
      api("/orders"),
      api("/notifications"),
      api("/analytics"),
    ]);
    setCatalog(c);
    setSuppliers(w);
    setOrders(o);
    setNotifications(n);
    setAnalytics(a);
    if (warehouse) setInventory(await api("/inventory"));
    if (retailer) setOutstanding(await api("/outstanding"));
  }
  async function openOrder(id) {
    const o = await api("/orders/" + id);
    setReceiptProposal(null);
    setSelected(o);
    setView("detail");
    setPackInputs(
      Object.fromEntries(
        o.reservations.map((r) => [
          r.id,
          {
            quantity: r.packed || r.quantity,
            barcode: "",
            batch_number: "",
            reason: "",
            event_key: crypto.randomUUID(),
          },
        ]),
      ),
    );
    setReceipt(
      Object.fromEntries(
        o.items.map((i) => [
          i.id,
          {
            quantity: i.received ?? i.packed,
            damaged: i.damaged_received || 0,
          },
        ]),
      ),
    );
    setVoice("");
    setProposal(null);
    setNotes("");
    setUnexpected("");
    if (qrRef.current) URL.revokeObjectURL(qrRef.current);
    qrRef.current = "";
    setQr("");
    if (o.parcel) {
      const res = await fetch(`/api/orders/${id}/qr`, {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      if (res.ok) {
        qrRef.current = URL.createObjectURL(await res.blob());
        setQr(qrRef.current);
      }
    }
  }
  useEffect(() => {
    if (!session) return;
    task(async () => {
      await refresh();
      const parcel = new URLSearchParams(location.search).get("parcel");
      if (parcel) {
        const data = await api("/parcels/" + encodeURIComponent(parcel));
        await openOrder(data.order.id);
      }
    });
    const socket = io({ auth: { token: session.token } });
    socket.on("refresh", () => refresh().catch((e) => setError(e.message)));
    return () => {
      socket.disconnect();
      scanner.current?.stop();
      if (qrRef.current) URL.revokeObjectURL(qrRef.current);
    };
  }, [session]);
  useEffect(() => {
    if (!camera || !video.current) return;
    let cancelled = false;
    import("@zxing/browser")
      .then(({ BrowserMultiFormatReader }) =>
        new BrowserMultiFormatReader().decodeFromVideoDevice(
          undefined,
          video.current,
          (result) => {
            if (result && !cancelled) {
              setPackInputs((p) => ({
                ...p,
                [scanTarget]: { ...p[scanTarget], barcode: result.getText() },
              }));
              scanner.current?.stop();
              setCamera(false);
            }
          },
        ),
      )
      .then((c) => {
        if (cancelled) c.stop();
        else scanner.current = c;
      })
      .catch((e) => {
        setError("Camera unavailable: " + e.message);
        setCamera(false);
      });
    return () => {
      cancelled = true;
      scanner.current?.stop();
    };
  }, [camera, scanTarget]);
  function patchLine(index, field, value) {
    setLines((current) =>
      current.map((l, i) => {
        if (i !== index) return l;
        return {
          ...l,
          [field]: value,
          ...(field === "product_id" && {
            strength_answer: undefined,
            exact_choice_confirmed: false,
            evidence: l.strength_answer ? l.evidence.slice(0, -1) : l.evidence,
          }),
        };
      }),
    );

    setRequestKey(crypto.randomUUID());
  }
  async function answerStrength(line, answer) {
    const result = await api("/clarify-strength", {
      source: line.clarification_source ?? line.evidence[0],
      answer,
      language_mode: languageMode,
    });
    setLines((current) =>
      current.map((item) =>
        item === line
          ? {
              ...item,
              product_id: result.product_id,
              strength_options: [],
              clarification_question: "",
              evidence: [...item.evidence, answer],
              strength_answer: answer,
              exact_choice_confirmed: true,
            }
          : item,
      ),
    );

    setRequestKey(crypto.randomUUID());
  }
  function newOrder(text = "", wid = "w1") {
    setDemoStrength(null);
    setTranscript(text);
    setOrderSource("pasted");
    setSupplier(wid);
    setExtraction(null);
    setLines([]);

    setAddressEdit(null);
    setRememberAddress(false);

    setRequestKey(crypto.randomUUID());
    setView("new");
  }
  function loadDemoOrder(mode, wholesaler = "w1") {
    const pack = languagePacks.find(({ id }) => id === mode);
    if (!pack?.demoTranscript) return;
    setLanguageMode(pack.id);
    newOrder(pack.demoTranscript, wholesaler);
  }
  async function extractOrder(baseOrderId) {
    const result = await api("/extract", {
      transcript,
      language_mode: languageMode,
      wholesaler_id: supplier,
      ...(baseOrderId ? { base_order_id: baseOrderId } : {}),
    });
    applyExtractedDraft(result);
  }
  function applyExtractedDraft(result) {
    setExtraction(result);
    setLines(
      result.items.map((i, index) => ({
        ...i,
        draft_index: index,
        product_id: i.product_id || "",
        quantity: i.quantity ?? "",
        unit: i.unit || "",
      })),
    );

    setRequestKey(crypto.randomUUID());
  }
  async function trySpokenCorrection() {
    const result = await api("/extract", {
      transcript: correctionExample,
      language_mode: "hinglish",
      wholesaler_id: supplier,
    });
    setLanguageMode("hinglish");
    newOrder(correctionExample, supplier);
    focusDemoReview.current = true;
    applyExtractedDraft(result);
  }
  async function repeatPreviousOrder(order) {
    const phrase = "Same as last order";
    const result = await api("/extract", {
      transcript: phrase,
      wholesaler_id: order.wholesaler_id,
      language_mode: languageMode,
      base_order_id: order.id,
    });
    newOrder(phrase, order.wholesaler_id);
    focusDemoReview.current = true;
    applyExtractedDraft(result);
  }
  function resolveRemoval(index, remove) {
    if (remove)
      setLines((current) =>
        current.filter((line) => line.draft_index !== index),
      );
    setExtraction((current) =>
      current
        ? {
            ...current,
            removals: current.removals?.filter(
              (proposal) => proposal.index !== index,
            ),
          }
        : current,
    );

    setRequestKey(crypto.randomUUID());
  }
  function changeLanguage(mode) {
    setLanguageMode(mode);
    setExtraction(null);
    setLines([]);

    setProposal(null);
    setReceiptProposal(null);
  }
  const languageControl = (
    <LanguageMode
      packs={languagePacks}
      value={languageMode}
      onChange={changeLanguage}
      disabled={busy}
    />
  );
  const ready =
    !extraction?.issues?.length &&
    !extraction?.removals?.length &&
    lines.length > 0 &&
    new Set(lines.map((line) => line.product_id)).size === lines.length &&
    lines.every(
      (l) =>
        l.product_id &&
        (!l.exact_choice_required || l.exact_choice_confirmed) &&
        Number.isInteger(Number(l.quantity)) &&
        Number(l.quantity) > 0 &&
        Number(l.quantity) <= 1000000 &&
        catalog.find((product) => product.id === l.product_id)?.unit === l.unit,
    );
  const payloadLines = () =>
    lines.map((l) => ({
      product_id: l.product_id,
      quantity: Number(l.quantity),
      unit: l.unit,
    }));
  const lastSupplierOrder = orders.find(
    (order) =>
      order.wholesaler_id === supplier &&
      !["cancelled", "expired"].includes(order.status),
  );
  const stockRequest =
    view === "new" && ready && session
      ? JSON.stringify({ wholesaler_id: supplier, items: payloadLines() })
      : "";
  useEffect(() => {
    setAvailability(null);
    setStockError("");
    if (!stockRequest) return;
    const controller = new AbortController();
    api("/availability", JSON.parse(stockRequest), controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted)
          setAvailability({ request: stockRequest, rows });
      })
      .catch((error) => {
        if (!controller.signal.aborted) setStockError(error.message);
      });
    return () => controller.abort();
  }, [stockRequest, session?.token, retryStock]);
  const stockRows =
    availability?.request === stockRequest ? availability?.rows : null;
  const shortfall = stockRows?.some((row) => row.supply < row.quantity);
  const deliveryAddress = (addressEdit ?? savedAddress).trim();
  const reorderDiff = extraction?.reorder_baseline
    ?.flatMap((prior) => {
      const line = lines.find((item) => item.product_id === prior.product_id);
      const name =
        catalog.find((product) => product.id === prior.product_id)?.name ??
        prior.product_id;
      if (
        !line ||
        extraction.removals?.some(
          (proposal) => proposal.index === line.draft_index,
        )
      )
        return [
          {
            kind: line ? "Proposed removal" : "Removed",
            name,
            before: prior.quantity,
            after: 0,
            unit: prior.unit,
          },
        ];
      return Number(line.quantity) === prior.quantity
        ? []
        : [
            {
              kind: "Changed",
              name,
              before: prior.quantity,
              after: line.quantity || "?",
              unit: line.unit,
            },
          ];
    })
    .concat(
      lines
        .filter(
          (line) =>
            line.product_id &&
            !extraction.reorder_baseline.some(
              (prior) => prior.product_id === line.product_id,
            ),
        )
        .map((line) => ({
          kind: "Added",
          name: catalog.find((product) => product.id === line.product_id)?.name,
          before: 0,
          after: line.quantity || "?",
          unit: line.unit,
        })),
    );
  async function orderAction(path, body = {}) {
    await api(`/orders/${selected.id}/${path}`, body);
    await refresh();
    await openOrder(selected.id);
    setNotice("Update saved and recorded in the audit history.");
  }
  async function pdf() {
    const res = await fetch(`/api/orders/${selected.id}/invoice.pdf`, {
      headers: { Authorization: `Bearer ${session.token}` },
    });
    if (!res.ok) throw Error("Invoice could not be downloaded");
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = `${short(selected.id)}-invoice.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const Badge = ({ value }) => (
    <span
      className={
        "badge " +
        (["disputed", "unavailable", "physical_shortage"].includes(value)
          ? "danger"
          : ["partial", "reserved", "packing"].includes(value)
            ? "warning"
            : "")
      }
    >
      {value?.replaceAll("_", " ")}
    </span>
  );
  const OrderTable = () =>
    orders.length ? (
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Order reference</th>
              <th>Created</th>
              <th>Status</th>
              <th>Review</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td>
                  <strong>{short(o.id)}</strong>
                </td>
                <td>{date(o.created_at)}</td>
                <td>
                  <Badge value={o.status} />
                </td>
                <td>
                  <button
                    className="text-button"
                    onClick={() => task(() => openOrder(o.id))}
                  >
                    Open order
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ) : (
      <div className="empty">
        No procurement orders yet.{" "}
        {retailer
          ? "Start by dictating an order."
          : "Confirmed retailer orders will appear here."}
      </div>
    );
  if (!session)
    return (
      <main className="login">
        <section className="login-story">
          <div className="brand">
            <span className="brand-mark">D</span> DealProof
          </div>
          <p className="eyebrow">SPEAK. VERIFY. FULFIL.</p>
          <h1>
            Every order.
            <br />
            Every item.
            <br />
            <em>Accounted for.</em>
          </h1>
          <p>
            One verifiable chain from the retailer’s request to the parcel they
            receive.
          </p>
          <div className="chain">
            <span>Requested</span>
            <span>Verified</span>
            <span>Delivered</span>
          </div>
          <small>B2B procurement prototype · Illustrative demo data</small>
        </section>
        <section className="login-form">
          <p className="eyebrow">YOUR PROCUREMENT WORKSPACE</p>
          <h2>Welcome to DealProof</h2>
          <p className="muted">
            Sign in to review, verify and fulfil with confidence.
          </p>
          {demoConfig.enabled && <p>Illustrative demo data</p>}
          {demoCards}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              task(async () => {
                const s = await api("/login", {
                  email: f.get("email"),
                  password: f.get("password"),
                });
                sessionStorage.setItem("dealproof-session", JSON.stringify(s));
                setSession(s);
              });
            }}
          >
            <label>
              Email
              <input
                name="email"
                type="email"
                required
                defaultValue={demoConfig.enabled ? "retailer@dealproof.demo" : ""}
                autoComplete="username"
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                required
                autoComplete="current-password"
              />
            </label>
            <button disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
          </form>
          {error && (
            <div role="alert" className="alert error">
              {error}
            </div>
          )}
          {demoConfig.enabled && <details>
            <summary>Demo accounts</summary>
            <p>retailer, admin, packer or receiver @dealproof.demo</p>
            <p>
              Password: DealProof-demo-2026! (unless changed in your
              environment)
            </p>
          </details>}
          <p className="footnote">
            Dictate orders with Wispr Flow after signing in.
          </p>
        </section>
      </main>
    );
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">D</span> DealProof
        </div>
        <div className="workspace">
          <small>PROCUREMENT WORKSPACE</small>
          <strong>
            {suppliers.find((s) => s.id === user.org_id)?.name ||
              "Retail pharmacy"}
          </strong>
          <Badge value={user.role} />
        </div>
        <nav>
          {[
            ["overview", "Overview"],
            ...(retailer ? [["new", "New voice order"]] : []),
            ["orders", "Orders"],
            ...(user.role === "admin" ? [["ledger", "Ledger"]] : []),
            ...(warehouse ? [["inventory", "Inventory"]] : []),
            ...(retailer ? [["outstanding", "Outstanding items"]] : []),
            ["notifications", "Notifications"],
            ["analytics", "Analytics"],
          ].map(([id, label]) => (
            <button
              key={id}
              className={view === id ? "active" : ""}
              onClick={() => {
                setError("");
                id === "new" ? newOrder() : setView(id);
              }}
            >
              {label}
              {id === "notifications" && <span>{notifications.length}</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <span className="verified-icon">✓</span>
          <strong>Integrity at every step</strong>
          <small>
            Requested · Reserved · Packed
            <br />
            Billed · Received
          </small>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <span>
            Pharmacy procurement{" "}
            <span className="muted">
              /{" "}
              {view === "detail"
                ? "Order verification"
                : view.replaceAll("_", " ")}
            </span>
          </span>
          <div className="account">
            <span>{user.email}</span>
            <button
              className="text-button"
              onClick={() => {
                sessionStorage.removeItem("dealproof-session");
                setSession(null);
                setSelected(null);
                setView("overview");
              }}
            >
              Sign out
            </button>
          </div>
        </header>
        <main className="content">
          {demoConfig.enabled && <section className="demo-banner">
            <p><strong>Illustrative demo data</strong> · Guided mode</p>
            {demoCards}
            <DemoGuide role={user.role} busy={busy} onLoad={loadSample} />
            {admin && <button className="secondary" disabled={busy} onClick={() => {
              if (window.confirm("Erase all local demo orders, stock changes and documents, then reseed demo data?")) {
                task(async () => {
                  await api("/demo/reset", { confirmed: true });
                  setSelected(null);
                  setView("overview");
                  await refresh();
                  setNotice("Demo data reset.");
                });
              }
            }}>Reset demo data</button>}
          </section>}

          <div className="prototype">
            B2B procurement prototype{" "}
            <span>
              Illustrative catalog · Demo tax 0% · Review every transaction
            </span>
          </div>
          {busy && (
            <div role="status" className="loading">
              Processing and verifying…
            </div>
          )}
          {error && (
            <div role="alert" className="alert error">
              {error}
            </div>
          )}
          {notice && (
            <div role="status" className="alert success">
              {notice}
            </div>
          )}
          {view === "overview" && (
            <>
              <div className="page-heading">
                <div>
                  <p className="eyebrow">THE COMPLETE PICTURE</p>
                  <h1>Procurement, with proof.</h1>
                  <p className="muted">
                    Know what was requested, what was packed and what was
                    billed.
                  </p>
                </div>
                {admin && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() =>
                      task(async () => {
                        setConfusables(await api("/catalog/confusables"));
                        setView("confusables");
                      })
                    }
                  >
                    Confusable SKUs
                  </button>
                )}
                {retailer && (
                  <button onClick={() => newOrder()}>New voice order</button>
                )}
              </div>
              <div className="stats">
                <Metric
                  label="Total orders"
                  value={analytics?.total_orders ?? "—"}
                  detail="Your organization’s orders"
                />
                <Metric
                  label="Verified invoice value"
                  value={money(analytics?.verified_invoice_value_paise)}
                  detail="Finalized invoices only"
                />
                <Metric
                  label="Goods excluded from billing"
                  value={money(
                    analytics?.potential_overbilling_prevented_paise,
                  )}
                  detail="Finalized packing vs. requested"
                />
                <Metric
                  label="Packing discrepancies"
                  value={analytics?.packing_discrepancies ?? 0}
                  detail="Physical shortage reports"
                />
              </div>
              <section className="integrity-banner">
                <div>
                  <p className="eyebrow">THE DEALPROOF CHAIN</p>
                  <h2>Confidence travels with every parcel.</h2>
                  <p>Each handoff is verified against the step before it.</p>
                </div>
                <div className="flow">
                  {[
                    "Requested",
                    "Reserved",
                    "Packed",
                    "Billed",
                    "Received",
                  ].map((v, i) => (
                    <span key={v}>
                      <b>{i + 1}</b>
                      {v}
                    </span>
                  ))}
                </div>
              </section>
              <section className="panel">
                <div className="panel-title">
                  <h2>Recent orders</h2>
                  <span className="muted">Persistent, auditable records</span>
                </div>
                <OrderTable />
              </section>
              <div className="two-col">
                <section className="panel">
                  <h2>Built for voice, ready for review</h2>
                  <p>
                    Focus an editable field and dictate with Wispr Flow. You can
                    also type. Dictation never submits an order automatically.
                  </p>
                  {retailer && demoConfig.enabled && (
                    <button
                      className="secondary"
                      disabled={!languagePacks.some(
                        ({ id, demoTranscript }) => id === "en" && demoTranscript,
                      )}
                      onClick={() => loadDemoOrder("en")}
                    >
                      Try the pharmacy demo
                    </button>
                  )}
                </section>
                <section className="panel">
                  <h2>Recent notifications</h2>
                  {notifications.slice(0, 3).map((n) => (
                    <div className="notification" key={n.id}>
                      <Badge value={n.kind} />
                      <p>{n.message}</p>
                      <small>{date(n.at)}</small>
                    </div>
                  ))}
                  {!notifications.length && (
                    <p className="muted">
                      Updates appear when orders are confirmed, packed or
                      dispatched.
                    </p>
                  )}
                </section>
              </div>
            </>
          )}
          {view === "confusables" && admin && (
            <section className="panel">
              <h1>Look-alike and sound-alike catalog pairs</h1>
              {confusables.length ? (
                confusables.map((pair) => (
                  <div
                    className="notification"
                    key={pair.product_ids.join("/")}
                  >
                    <strong>
                      {pair.product_ids
                        .map((id) => {
                          const product = catalog.find(
                            (item) => item.id === id,
                          );
                          return product
                            ? [
                                product.name,
                                product.strength,
                                product.pack_size,
                                id,
                              ]
                                .filter(Boolean)
                                .join(" · ")
                            : id;
                        })
                        .join(" / ")}
                    </strong>
                    <p>{pair.reason}</p>
                  </div>
                ))
              ) : (
                <p>No catalog pairs currently flagged.</p>
              )}
            </section>
          )}
          {view === "new" && retailer && (
            <>
              <div className="page-heading">
                <div>
                  <h1>New voice order</h1>
                  <p className="muted">
                    Speak naturally, even if you change your mind. Review what
                    DealProof heard before confirming.
                  </p>
                </div>
                {demoConfig.enabled && <label className="demo-order-picker">
                  Demo order language
                  <select
                    disabled={busy || !languagePacks.length}
                    value=""
                    onChange={(e) => loadDemoOrder(e.target.value, supplier)}
                  >
                    <option value="" disabled>
                      Choose a sample order
                    </option>
                    {languagePacks
                      .filter(({ demoTranscript }) => demoTranscript)
                      .map(({ id, displayName }) => (
                        <option value={id} key={id}>
                          {displayName}
                        </option>
                      ))}
                  </select>
                </label>}
              </div>
              <section className="panel">
                <VoiceField
                  {...voiceConfig}
                  label="Order transcript"
                  rows={transcript.length > 140 ? 5 : 2}
                  compact
                  value={transcript}
                  placeholder="Speak or paste your order"
                  onChange={(value, source) => {
                    setOrderSource(source);
                    setTranscript(value);
                    setExtraction(null);
                    setLines([]);
                  }}
                />
                {orderSource === "sample-phrase" && <p>Source · sample phrase</p>}
                {!transcript.trim() && lastSupplierOrder && (
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      task(() => repeatPreviousOrder(lastSupplierOrder))
                    }
                  >
                    Repeat last order
                  </button>
                )}
                <details className="order-options">
                  <summary>
                    {suppliers.find((item) => item.id === supplier)?.name ??
                      "Wholesaler"}{" "}
                    · {selectedLanguage?.displayName ?? "Language"} · Change
                  </summary>
                  <label>
                    Wholesaler
                    <select
                      value={supplier}
                      onChange={(e) => {
                        setSupplier(e.target.value);
                        if (
                          extraction?.base_order_id ||
                          extraction?.reorder_choices
                        ) {
                          setExtraction(null);
                          setLines([]);
                        }

                        setRequestKey(crypto.randomUUID());
                      }}
                    >
                      {suppliers.map((s) => (
                        <option value={s.id} key={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {languageControl}
                </details>
                <div className="field-footer">
                  <button
                    disabled={busy || !transcript.trim()}
                    onClick={() => task(extractOrder)}
                  >
                    Review my order
                  </button>
                </div>
              </section>
              {demoConfig.enabled && !transcript.trim() && (
                <section className="correction-demo">
                  <div>
                    <h2>Try changing a quantity mid-order</h2>
                    <p>“{correctionExample}”</p>
                  </div>
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy || !languagePacks.length}
                    onClick={() => task(trySpokenCorrection)}
                  >
                    Preview this example
                  </button>
                </section>
              )}
              {extraction && (
                <section className="panel">
                  <div className="panel-title">
                    <h2 ref={reviewHeading} tabIndex={-1}>
                      Review extracted items
                    </h2>
                    {extraction.mode && <small className="muted">Draft</small>}
                  </div>
                  <SpokenChanges lines={lines} catalog={catalog} />
                  {extraction.reorder_choices && (
                    <div className="alert">
                      <p>Which confirmed order should be repeated?</p>
                      {extraction.reorder_choices.map((order, index) => (
                        <button
                          type="button"
                          className="secondary"
                          key={order.id}
                          disabled={busy}
                          onClick={() => task(() => extractOrder(order.id))}
                        >
                          {short(order.id)} · {date(order.created_at)}
                          {index === 0 ? " · Latest" : ""}
                        </button>
                      ))}
                    </div>
                  )}
                  {extraction.base_order_id && (
                    <details open>
                      <summary>
                        Spoken changes compared with{" "}
                        {short(extraction.base_order_id)}
                      </summary>
                      {reorderDiff?.length ? (
                        reorderDiff.map((change, index) => (
                          <p key={index}>
                            {change.kind}: {change.name} · {change.before} →{" "}
                            {change.after} {change.unit}
                          </p>
                        ))
                      ) : (
                        <p>Same quantities as the previous order.</p>
                      )}
                      <p>
                        Review the final draft lines below before confirming.
                      </p>
                    </details>
                  )}
                  {extraction.warnings?.map((w) => (
                    <p className="alert" key={w}>
                      {w}
                    </p>
                  ))}
                  {selectedLanguage?.readAloudTested &&
                    "speechSynthesis" in window && (
                      <button
                        type="button"
                        className="secondary"
                        disabled={busy || !ready}
                        onClick={() => {
                          const summary = lines
                            .map((line) => {
                              const product = catalog.find(
                                (entry) => entry.id === line.product_id,
                              );
                              return `${line.quantity} ${line.unit}, ${product.name} ${product.strength}, ${product.pack_size} per ${line.unit}`;
                            })
                            .join(". ");
                          const speech = new SpeechSynthesisUtterance(summary);
                          speech.lang = "en-IN";
                          window.speechSynthesis.cancel();
                          window.speechSynthesis.speak(speech);
                        }}
                      >
                        Read draft aloud
                      </button>
                    )}
                  {extraction.issues?.map(({ phrase, question }, index) => (
                    <p className="warning-text" key={index}>
                      “{phrase}” — {question} Edit the transcript and extract
                      again.
                    </p>
                  ))}
                  {extraction.removals?.map(
                    ({ index, phrase, product_name }) => (
                      <div className="alert" key={index + phrase}>
                        <p>
                          Remove {product_name}? “{phrase}”
                        </p>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => resolveRemoval(index, true)}
                        >
                          Remove line
                        </button>{" "}
                        <button
                          type="button"
                          className="secondary"
                          disabled={busy}
                          onClick={() => resolveRemoval(index, false)}
                        >
                          Keep line
                        </button>
                      </div>
                    ),
                  )}
                  {lines.map((line, index) => {
                    const product = catalog.find(
                      (item) => item.id === line.product_id,
                    );
                    const validUnit = product?.unit === line.unit;
                    const needsExact =
                      line.exact_choice_required &&
                      !line.exact_choice_confirmed;
                    const needsInput =
                      !product || !Number(line.quantity) || !validUnit;
                    return (
                      <article
                        className="quick-order-line"
                        key={line.draft_index}
                      >
                        <div className="quick-order-summary">
                          <strong>
                            {product?.name ?? line.product_name}
                            {product?.strength ? ` ${product.strength}` : ""}
                          </strong>
                          {Number(line.quantity) > 0 && (
                            <span>
                              {line.quantity} {line.unit}
                              {Number(line.quantity) === 1 ? "" : "s"}
                            </span>
                          )}
                        </div>
                        {(!product || !line.quantity) &&
                          line.clarification_question && (
                            <p>{line.clarification_question}</p>
                          )}
                        {!product && line.strength_options?.length > 0 && (
                          <>
                            <div className="quick-choices">
                              {line.strength_options.map((strength) => (
                                <button
                                  type="button"
                                  className="secondary"
                                  key={strength}
                                  disabled={busy}
                                  onClick={() =>
                                    task(() => answerStrength(line, strength))
                                  }
                                >
                                  {strength}
                                </button>
                              ))}
                            </div>
                            <details>
                              <summary>Answer by voice</summary>
                              <StrengthAnswer
                                sample={demoConfig.enabled ? demoStrength : null}
                                voiceConfig={voiceConfig}
                                busy={busy}
                                onAnswer={(answer) =>
                                  task(() => answerStrength(line, answer))
                                }
                              />
                            </details>
                          </>
                        )}
                        {product && needsExact && (
                          <button
                            type="button"
                            className="secondary"
                            disabled={busy}
                            onClick={() =>
                              patchLine(index, "exact_choice_confirmed", true)
                            }
                          >
                            Yes, {product.name}{" "}
                            {product.strength || product.pack_size}
                          </button>
                        )}
                        <details
                          open={
                            needsInput && !line.strength_options?.length
                              ? true
                              : undefined
                          }
                        >
                          <summary>
                            {needsInput
                              ? "Fix product, quantity or unit"
                              : "Edit or see evidence"}
                          </summary>
                          {!validUnit && product && (
                            <p>
                              Sold by the {product.unit}. Say or select the
                              quantity in {product.unit}s.
                            </p>
                          )}
                          <div className="extract-line">
                            <label>
                              Catalog product
                              <select
                                disabled={busy}
                                value={line.product_id}
                                onChange={(e) =>
                                  patchLine(index, "product_id", e.target.value)
                                }
                              >
                                <option value="">Choose a product</option>
                                {catalog.map((item) => (
                                  <option key={item.id} value={item.id}>
                                    {item.name} {item.strength} ·{" "}
                                    {item.pack_size} · per {item.unit}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label>
                              Quantity
                              <input
                                type="number"
                                min="1"
                                max="1000000"
                                value={line.quantity}
                                disabled={busy}
                                onChange={(e) =>
                                  patchLine(index, "quantity", e.target.value)
                                }
                              />
                            </label>
                            <label>
                              Unit
                              <select
                                disabled={busy}
                                value={line.unit}
                                onChange={(e) =>
                                  patchLine(index, "unit", e.target.value)
                                }
                              >
                                <option value="">Choose a unit</option>
                                {[
                                  "strip",
                                  "tablet",
                                  "bottle",
                                  "box",
                                  "unit",
                                ].map((unit) => (
                                  <option key={unit}>{unit}</option>
                                ))}
                              </select>
                            </label>
                            <button
                              type="button"
                              className="text-button"
                              disabled={busy}
                              onClick={() =>
                                resolveRemoval(line.draft_index, true)
                              }
                            >
                              Remove
                            </button>
                          </div>
                          {line.why_asked && (
                            <p>Why we asked: {line.why_asked}</p>
                          )}
                          {line.evidence?.map((phrase, i) => (
                            <p key={i}>“{phrase}”</p>
                          ))}
                        </details>
                      </article>
                    );
                  })}
                  {extraction.delivery_preference && (
                    <p>Delivery preference: {extraction.delivery_preference}</p>
                  )}
                  {extraction.additional_instructions?.length > 0 && (
                    <p>{extraction.additional_instructions.join("; ")}</p>
                  )}
                  {stockRequest && !stockRows && !stockError && (
                    <p role="status">Checking stock…</p>
                  )}
                  {stockRequest && stockError && (
                    <p role="alert">
                      {stockError}{" "}
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setRetryStock((count) => count + 1)}
                      >
                        Try again
                      </button>
                    </p>
                  )}
                </section>
              )}
              {stockRows && (
                <section className="panel">
                  <h2>Confirm your order</h2>
                  <p>
                    {suppliers.find((item) => item.id === supplier)?.name ??
                      "Selected wholesaler"}
                  </p>
                  <ul className="stock-summary">
                    {stockRows.map((row) => {
                      const product = catalog.find(
                        (item) => item.id === row.product_id,
                      );
                      return (
                        <li key={row.product_id}>
                          <strong>
                            {product?.name} {product?.strength}
                          </strong>
                          <span>
                            {row.supply < row.quantity
                              ? `${row.supply} of ${row.quantity}`
                              : row.quantity}{" "}
                            {row.unit}
                            {row.quantity === 1 ? "" : "s"} available
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="total">
                    Available order total{" "}
                    {money(
                      stockRows.reduce(
                        (total, row) =>
                          total + (row.price_paise ?? 0) * row.supply,
                        0,
                      ),
                    )}
                  </p>
                  {shortfall && (
                    <p className="alert">
                      Some items are short. Confirm only if you want the
                      available stock.
                    </p>
                  )}
                  <p>
                    <strong>Deliver to</strong>{" "}
                    {deliveryAddress ||
                      "Address to be arranged with the wholesaler"}
                  </p>
                  <details className="order-options">
                    <summary>
                      {deliveryAddress
                        ? "Change delivery address"
                        : "Add a delivery address"}
                    </summary>
                    <label>
                      Delivery address
                      <textarea
                        rows={2}
                        maxLength={600}
                        value={addressEdit ?? savedAddress}
                        disabled={busy}
                        onChange={(e) => {
                          setAddressEdit(e.target.value);
                          setRequestKey(crypto.randomUUID());
                        }}
                      />
                    </label>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={rememberAddress}
                        disabled={busy || !deliveryAddress}
                        onChange={(e) => {
                          setRememberAddress(e.target.checked);
                          setRequestKey(crypto.randomUUID());
                        }}
                      />
                      Use this address for future orders
                    </label>
                  </details>
                  <button
                    disabled={
                      busy ||
                      stockRows.every((row) => row.supply === 0) ||
                      stockRows.some((row) => row.price_paise === null)
                    }
                    onClick={() =>
                      task(async () => {
                        const o = await api("/orders", {
                          wholesaler_id: supplier,
                          transcript,
                          items: payloadLines().map((item) => ({
                            ...item,
                            expected_available_quantity: stockRows.find(
                              (row) => row.product_id === item.product_id,
                            ).supply,
                          })),
                          delivery_preference: extraction.delivery_preference,
                          additional_instructions: [
                            ...extraction.additional_instructions,
                            ...lines
                              .filter((line) => line.strength_answer)
                              .map(
                                (line) =>
                                  `Strength clarified for ${line.product_name}: ${line.strength_answer}`,
                              ),
                          ],
                          ...(deliveryAddress && {
                            delivery_address: deliveryAddress,
                            remember_delivery_address: rememberAddress,
                          }),
                          accept_partial: Boolean(shortfall),
                          confirmed: true,
                          idempotency_key: requestKey,
                          voice: {
                            language_mode: languageMode,
                            source: orderSource,
                            ...(extraction.base_order_id && {
                              base_order_id: extraction.base_order_id,
                            }),
                            clarifications: lines
                              .filter((line) => line.strength_answer)
                              .map((line) => ({
                                source:
                                  line.clarification_source ?? line.evidence[0],
                                answer: line.strength_answer,
                              })),
                          },
                        }).catch((error) => {
                          if (error.status === 409)
                            setRetryStock((count) => count + 1);
                          throw error;
                        });
                        if (rememberAddress && deliveryAddress)
                          setSavedAddress(deliveryAddress);
                        await refresh();
                        await openOrder(o.id);
                      })
                    }
                  >
                    {shortfall ? "Confirm available items" : "Confirm order"}
                  </button>
                  <p className="footnote">
                    Stock is rechecked atomically at confirmation. This draft
                    reserves nothing.
                  </p>
                </section>
              )}
            </>
          )}
          {view === "orders" && (
            <>
              <div className="page-heading">
                <div>
                  <p className="eyebrow">TRANSACTION HISTORY</p>
                  <h1>Your orders</h1>
                </div>
              </div>
              <section className="panel">
                <OrderTable />
              </section>
            </>
          )}
          {view === "ledger" && <Ledger api={api} />}
          {view === "order-ledger" && selected && <>
            <button onClick={() => setView("detail")}>Back to order</button>
            <Ledger api={api} orderId={selected.id} />
          </>}
          {view === "voice-receipt" && selected && voiceReceipt && (
            <section className="panel">
              <h1>Voice receipt · {short(selected.id)}</h1>
              <p>
                Tamper-evident record-keeping inside DealProof. This is not
                legal proof or proof of identity.
              </p>
              <p>
                Capture source is reported by the app from the input method
                selected. It does not authenticate the speaker.
              </p>
              <button
                type="button"
                className="secondary"
                onClick={() => setView("detail")}
              >
                Back to order
              </button>{" "}
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  task(async () => {
                    setVoiceReceipt(
                      await api(`/orders/${selected.id}/voice-receipt`),
                    );
                    setVerifiedReceipt(true);
                  })
                }
              >
                Verify record
              </button>
              {verifiedReceipt && (
                <p role="status">
                  Chain status: <strong>{voiceReceipt.status}</strong>
                </p>
              )}
              {voiceReceipt.partial && (
                <p>Earlier actions may predate receipt tracking.</p>
              )}
              <ol>
                {voiceReceipt.events.map((event) => (
                  <li className="notification" key={event.sequence_no}>
                    <strong>{event.event_kind.replaceAll("_", " ")}</strong>
                    <p>
                      {date(event.recorded_at)} · {event.actor_id}
                    </p>
                    {event.payload?.raw_text && (
                      <p>“{event.payload.raw_text}”</p>
                    )}
                    {event.payload?.phrase && <p>“{event.payload.phrase}”</p>}
                    <details>
                      <summary>Event details</summary>
                      <pre>{JSON.stringify(event.payload, null, 2)}</pre>
                      <p>
                        SHA-256: <code>{event.event_hash}</code>
                      </p>
                    </details>
                  </li>
                ))}
              </ol>
            </section>
          )}
          {view === "detail" && selected && (
            <>
              <div className="page-heading">
                <div>
                  <p className="eyebrow">VERIFIABLE ORDER RECORD</p>
                  <h1>{short(selected.id)}</h1>
                  <Badge value={selected.status} />
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={() =>
                      task(async () => {
                        setVoiceReceipt(
                          await api(`/orders/${selected.id}/voice-receipt`),
                        );
                        setVerifiedReceipt(false);
                        setView("voice-receipt");
                      })
                    }
                  >
                    Voice receipt
                  </button>
                  <button className="secondary" onClick={() => setView("order-ledger")}>Ledger</button>
                </div>
                <button
                  className="secondary"
                  onClick={() => task(() => openOrder(selected.id))}
                >
                  Refresh order
                </button>
              </div>
              <section className="panel">
                <div className="panel-title">
                  <h2>Quantity reconciliation</h2>
                  <span className="muted">
                    Original unit retained at every step
                  </span>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        {[
                          "Product / unit",
                          "Requested",
                          "Reserved",
                          "Picked",
                          "Packed",
                          "Billed",
                          "Received",
                        ].map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {selected.items.map((i) => (
                        <tr key={i.id}>
                          <td>
                            <strong>
                              {i.name} {i.strength}
                            </strong>
                            <small>
                              {i.pack_size} · {i.unit}
                            </small>
                          </td>
                          {[
                            "requested",
                            "reserved",
                            "picked",
                            "packed",
                            "billed",
                            "received",
                          ].map((k) => (
                            <td key={k}>{i[k] ?? "—"}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="order-totals">
                  <span>
                    Requested{" "}
                    <b>
                      {money(
                        selected.items.reduce(
                          (s, i) => s + i.requested * i.price_paise,
                          0,
                        ),
                      )}
                    </b>
                  </span>
                  <span>
                    Physically packed{" "}
                    <b>
                      {money(
                        selected.items.reduce(
                          (s, i) => s + i.packed * i.price_paise,
                          0,
                        ),
                      )}
                    </b>
                  </span>
                  <span>
                    Verified invoice{" "}
                    <b>
                      {selected.invoice
                        ? money(selected.invoice.total_paise)
                        : "Pending"}
                    </b>
                  </span>
                  {selected.invoice && (
                    <span>
                      Goods excluded from billing{" "}
                      <b>
                        {money(
                          selected.items.reduce(
                            (total, item) =>
                              total +
                              (item.requested - item.billed) * item.price_paise,
                            0,
                          ),
                        )}
                      </b>
                    </span>
                  )}
                </div>
                <details>
                  <summary>Original transcript & instructions</summary>
                  <p>{selected.transcript}</p>
                  <p>{selected.delivery_preference}</p>
                  {selected.delivery_address && (
                    <p>Delivery address: {selected.delivery_address}</p>
                  )}
                  <p>{selected.instructions.join("; ")}</p>
                </details>
              </section>
              {warehouse &&
                ["reserved", "packing"].includes(selected.status) && (
                  <section className="panel">
                    <h2>Physical packing verification</h2>
                    <p>
                      Scan or enter the exact barcode and batch from the
                      physical product. Quantities are absolute totals for each
                      reservation.
                    </p>
                    {receiptSource === "sample-phrase" && <p>Source · sample phrase</p>}
                    {languageControl}
                    <VoiceField
                      {...voiceConfig}
                      label="Packing exception"
                      value={voice}
                      onChange={(value, source) => {
                        setVoice(value);
                        setPackSource(source);
                        setProposal(null);
                      }}
                      placeholder="Dolo 650, aath strips pack kiye, chaar short."
                    />
                    <button
                      className="secondary"
                      disabled={busy || !voice.trim()}
                      onClick={() =>
                        task(async () =>
                          setProposal(
                            await api("/exception-preview", {
                              transcript: voice,
                              language_mode: languageMode,
                            }),
                          ),
                        )
                      }
                    >
                      Preview exception
                    </button>
                    {packSource === "sample-phrase" && <p>Source · sample phrase</p>}
                    {proposal && (
                      <div className="alert">
                        <p>
                          Proposed:{" "}
                          {catalog.find((p) => p.id === proposal.product_id)
                            ?.name || "Product needs clarification"}{" "}
                          · {proposal.quantity ?? "?"} {proposal.unit}. Review
                          the batch below.
                        </p>
                        {proposal.why_asked && (
                          <p>Why we asked: {proposal.why_asked}</p>
                        )}
                        <button
                          className="secondary"
                          disabled={busy}
                          onClick={() => {
                            const item = selected.items.find(
                              (i) => i.product_id === proposal.product_id,
                            );
                            const rs = selected.reservations.filter(
                              (r) => r.active && r.order_item_id === item?.id,
                            );
                            if (
                              rs.length !== 1 ||
                              proposal.quantity === null ||
                              proposal.unit !== item?.unit ||
                              proposal.quantity > rs[0]?.quantity
                            ) {
                              setError(
                                "Select the exact batch and quantity manually; proposal is ambiguous.",
                              );
                              return;
                            }
                            setPackInputs((p) => ({
                              ...p,
                              [rs[0].id]: {
                                ...p[rs[0].id],
                                quantity: proposal.quantity,
                                reason: voice,
                                voice: {
                                  language_mode: languageMode,
                                  source: packSource,
                                },
                              },
                            }));
                          }}
                        >
                          Use proposed quantity in checklist
                        </button>
                      </div>
                    )}
                    {selected.reservations
                      .filter((r) => r.active)
                      .map((r) => {
                        const item = selected.items.find(
                            (i) => i.id === r.order_item_id,
                          ),
                          v = packInputs[r.id] || {};
                        return (
                          <div className="packing-card" key={r.id}>
                            <div className="panel-title">
                              <h3>
                                {item.name} {item.strength} · {item.pack_size}
                              </h3>
                              <Badge
                                value={
                                  r.packed === r.quantity
                                    ? "verified"
                                    : "review"
                                }
                              />
                            </div>
                            <p>
                              Reserved: {r.quantity} {item.unit} · Expected
                              batch: {r.batch_number} · Expires: {r.expiry}
                            </p>
                            <div className="three-col">
                              <label>
                                Physical barcode
                                <input
                                  value={v.barcode || ""}
                                  onChange={(e) =>
                                    setPackInputs((p) => ({
                                      ...p,
                                      [r.id]: {
                                        ...p[r.id],
                                        barcode: e.target.value,
                                      },
                                    }))
                                  }
                                />
                              </label>
                              <label>
                                Physical batch number
                                <input
                                  value={v.batch_number || ""}
                                  onChange={(e) =>
                                    setPackInputs((p) => ({
                                      ...p,
                                      [r.id]: {
                                        ...p[r.id],
                                        batch_number: e.target.value,
                                      },
                                    }))
                                  }
                                />
                              </label>
                              <label>
                                Quantity physically found
                                <input
                                  type="number"
                                  min="0"
                                  max={r.quantity}
                                  value={v.quantity ?? ""}
                                  onChange={(e) =>
                                    setPackInputs((p) => ({
                                      ...p,
                                      [r.id]: {
                                        ...p[r.id],
                                        quantity: e.target.value,
                                      },
                                    }))
                                  }
                                />
                              </label>
                            </div>
                            <label>
                              Shortage reason
                              <input
                                value={v.reason || ""}
                                placeholder="Required if fewer units are found"
                                onChange={(e) =>
                                  setPackInputs((p) => ({
                                    ...p,
                                    [r.id]: {
                                      ...p[r.id],
                                      reason: e.target.value,
                                      voice: undefined,
                                    },
                                  }))
                                }
                              />
                            </label>
                            <div className="actions">
                              <button
                                className="secondary"
                                onClick={() => {
                                  setScanTarget(r.id);
                                  setCamera(true);
                                }}
                              >
                                Scan barcode
                              </button>
                              <button
                                disabled={busy || !v.barcode || !v.batch_number}
                                onClick={() =>
                                  task(() =>
                                    orderAction("pack", {
                                      item_id: item.id,
                                      reservation_id: r.id,
                                      event_key: v.event_key,
                                      barcode: v.barcode,
                                      batch_number: v.batch_number,
                                      quantity: Number(v.quantity),
                                      reason: v.reason || "",
                                      ...(v.voice && { voice: v.voice }),
                                      confirmed: true,
                                    }),
                                  )
                                }
                              >
                                Confirm physical count
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    {camera && (
                      <div className="camera">
                        <video ref={video} />
                        <button
                          onClick={() => {
                            scanner.current?.stop();
                            setCamera(false);
                          }}
                        >
                          Stop camera
                        </button>
                      </div>
                    )}
                    <button
                      disabled={busy}
                      onClick={() => task(() => orderAction("finish-packing"))}
                    >
                      Finalize verified packing
                    </button>
                  </section>
                )}
              <div className="actions">
                {["reserved", "packing"].includes(selected.status) &&
                  ["retailer", "admin"].includes(user.role) && (
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => task(() => orderAction("cancel"))}
                    >
                      Cancel & release reservations
                    </button>
                  )}
                {admin && selected.status === "packed" && (
                  <button
                    disabled={busy}
                    onClick={() => task(() => orderAction("invoice"))}
                  >
                    Generate packed-only invoice
                  </button>
                )}
                {admin && selected.status === "invoiced" && (
                  <button
                    disabled={busy}
                    onClick={() => task(() => orderAction("dispatch"))}
                  >
                    Verify invoice & dispatch parcel
                  </button>
                )}
                {selected.invoice && (
                  <button className="secondary" onClick={() => task(pdf)}>
                    Download verified invoice
                  </button>
                )}
                {admin &&
                  ["packed", "invoiced", "dispatched"].includes(
                    selected.status,
                  ) && (
                    <button
                      className="secondary"
                      onClick={() =>
                        task(async () => {
                          const r = await api(
                            `/orders/${selected.id}/billing-check`,
                            {
                              items: selected.items.map((i) => ({
                                item_id: i.id,
                                quantity: i.requested,
                              })),
                            },
                          );
                          setNotice(
                            r.accepted
                              ? "Requested quantities match packed goods."
                              : `Legacy billing attempt rejected: ${r.errors.length} mismatched lines. No invoice was changed.`,
                          );
                          await refresh();
                        })
                      }
                    >
                      Test legacy overbilling rejection
                    </button>
                  )}
              </div>
              {selected.parcel && (
                <section className="panel parcel">
                  <div>
                    <p className="eyebrow">PARCEL VERIFICATION</p>
                    <h2>One parcel. One verified manifest.</h2>
                    <p>
                      Manifest version {selected.parcel.manifest_version} ·
                      Parcel {short(selected.parcel.id)}
                    </p>
                    <p className="muted">
                      Scanning opens the authenticated checklist. Confirm the
                      actual contents separately.
                    </p>
                  </div>
                  {qr && (
                    <img
                      src={qr}
                      alt="Parcel verification QR code"
                      width="150"
                      height="150"
                    />
                  )}
                </section>
              )}
              {["retailer", "receiver"].includes(user.role) &&
                selected.status === "dispatched" && (
                  <section className="panel">
                    <h2>Confirm physical delivery</h2>
                    {selected.items.map((i) => (
                      <div className="receipt-line" key={i.id}>
                        <strong>
                          {i.name} {i.strength}
                          <small>
                            Manifest: {i.packed} {i.unit}
                          </small>
                        </strong>
                        <label>
                          Actually received
                          <input
                            type="number"
                            min="0"
                            value={receipt[i.id]?.quantity ?? 0}
                            onChange={(e) =>
                              setReceipt((r) => ({
                                ...r,
                                [i.id]: {
                                  ...r[i.id],
                                  quantity: e.target.value,
                                },
                              }))
                            }
                          />
                        </label>
                        <label>
                          Of these, damaged
                          <input
                            type="number"
                            min="0"
                            value={receipt[i.id]?.damaged ?? 0}
                            onChange={(e) =>
                              setReceipt((r) => ({
                                ...r,
                                [i.id]: { ...r[i.id], damaged: e.target.value },
                              }))
                            }
                          />
                        </label>
                      </div>
                    ))}
                    <label>
                      Unexpected products (one per line)
                      <textarea
                        value={unexpected}
                        onChange={(e) => setUnexpected(e.target.value)}
                      />
                    </label>
                    {languageControl}
                    <VoiceField
                      {...voiceConfig}
                      label="Delivery discrepancy notes"
                      value={notes}
                      maxLength={2000}
                      onChange={(value, source) => {
                        setNotes(value);
                        setReceiptSource(source);
                        setReceiptProposal(null);
                      }}
                      placeholder="Dolo 650, two strips missing."
                    />
                    <button
                      className="secondary"
                      disabled={busy || !notes.trim()}
                      onClick={() =>
                        task(async () => {
                          const proposal = await api(
                            `/orders/${selected.id}/receipt-preview`,
                            { transcript: notes, language_mode: languageMode },
                          );
                          setReceiptProposal(proposal);
                        })
                      }
                    >
                      Preview spoken count
                    </button>
                    {receiptProposal && (
                      <div className="alert">
                        <p>
                          Confirm exact SKU:{" "}
                          {
                            selected.items.find(
                              (item) => item.id === receiptProposal.item_id,
                            )?.name
                          }{" "}
                          {
                            selected.items.find(
                              (item) => item.id === receiptProposal.item_id,
                            )?.strength
                          }
                          {" · "}
                          {receiptProposal.received} received.
                        </p>
                        {receiptProposal.why_asked && (
                          <p>Why we asked: {receiptProposal.why_asked}</p>
                        )}
                        <button
                          type="button"
                          className="secondary"
                          disabled={busy}
                          onClick={() => {
                            setReceipt((current) => ({
                              ...current,
                              [receiptProposal.item_id]: {
                                ...current[receiptProposal.item_id],
                                quantity: receiptProposal.received,
                              },
                            }));
                            setReceiptProposal(null);
                          }}
                        >
                          Apply count to checklist
                        </button>
                      </div>
                    )}
                    <button
                      disabled={busy || Boolean(receiptProposal)}
                      onClick={() =>
                        task(() =>
                          orderAction("receive", {
                            items: selected.items.map((i) => ({
                              item_id: i.id,
                              quantity: Number(receipt[i.id].quantity),
                              damaged: Number(receipt[i.id].damaged),
                            })),
                            unexpected: unexpected
                              .split("\n")
                              .filter((s) => s.trim()),
                            notes,
                            ...(notes.trim() && {
                              voice: {
                                language_mode: languageMode,
                                source: receiptSource,
                              },
                            }),
                            confirmed: true,
                          }),
                        )
                      }
                    >
                      Confirm received quantities & report discrepancies
                    </button>
                  </section>
                )}
              {selected.discrepancies.length > 0 && (
                <section className="panel">
                  <h2>Discrepancy history</h2>
                  {selected.discrepancies.map((d) => (
                    <div className="notification" key={d.id}>
                      <Badge value={d.kind} />
                      <p>{d.details}</p>
                      <small>
                        {date(d.at)} · {d.status}
                      </small>
                    </div>
                  ))}
                </section>
              )}
              {selected.disputes.length > 0 && (
                <section className="panel">
                  <h2>Delivery disputes</h2>
                  {selected.disputes.map((d) => (
                    <details key={d.id}>
                      <summary>Evidence report · {date(d.at)}</summary>
                      <pre>{JSON.stringify(JSON.parse(d.report), null, 2)}</pre>
                    </details>
                  ))}
                </section>
              )}
            </>
          )}
          {view === "inventory" && warehouse && (
            <>
              <div className="page-heading">
                <div>
                  <p className="eyebrow">ELIGIBLE STOCK, BY BATCH</p>
                  <h1>Inventory</h1>
                  <p className="muted">
                    Sellable quantity excludes reservations, damage, quarantine
                    and expired batches.
                  </p>
                </div>
              </div>
              {admin && (
                <section className="panel">
                  <h2>Approve an inventory count</h2>
                  <VoiceField
                    {...voiceConfig}
                    label="Physical inventory count"
                    value={voice}
                    onChange={(value) => {
                      setVoice(value);
                      setProposal(null);
                      setAdjustQty("");
                    }}
                    placeholder="Fifty strips of Dolo 650 are physically available."
                  />
                  <button
                    className="secondary"
                    disabled={busy || !voice.trim()}
                    onClick={() =>
                      task(async () => {
                        const p = await api("/inventory-preview", {
                          transcript: voice,
                        });
                        setProposal(p);
                        setAdjustQty(p.quantity ?? "");
                      })
                    }
                  >
                    Preview count
                  </button>
                  {proposal && (
                    <p className="alert">
                      {proposal.warning} Product:{" "}
                      {catalog.find((p) => p.id === proposal.product_id)
                        ?.name || "Clarify exact SKU"}
                      ; quantity: {proposal.quantity ?? "Clarify"}.
                    </p>
                  )}
                  <div className="three-col">
                    <label>
                      Exact inventory / batch
                      <select
                        value={adjustBatch}
                        onChange={(e) => setAdjustBatch(e.target.value)}
                      >
                        <option value="">Select batch</option>
                        {inventory.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.name} {i.strength} · {i.pack_size} ·{" "}
                            {i.batch_number}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Approved total on-hand
                      <input
                        type="number"
                        min="0"
                        value={adjustQty}
                        onChange={(e) => setAdjustQty(e.target.value)}
                      />
                    </label>
                    <label>
                      Reason
                      <input
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      />
                    </label>
                  </div>
                  <button
                    disabled={
                      busy ||
                      !adjustBatch ||
                      adjustQty === "" ||
                      reason.trim().length < 5
                    }
                    onClick={() =>
                      task(async () => {
                        await api(`/inventory/${adjustBatch}/adjust`, {
                          on_hand: Number(adjustQty),
                          reason,
                          confirmed: true,
                        });
                        await refresh();
                        setNotice(
                          "Approved adjustment saved with immutable stock movement and audit event.",
                        );
                      })
                    }
                  >
                    Approve stock adjustment
                  </button>
                </section>
              )}
              <section className="panel">
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        {[
                          "Exact product",
                          "Batch / expiry",
                          "On hand",
                          "Reserved",
                          "Damaged / quarantined",
                          "Available",
                          "Review",
                        ].map((h) => (
                          <th key={h}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {inventory.map((i) => (
                        <tr key={i.id}>
                          <td>
                            {i.name} {i.strength}
                            <small>
                              {i.pack_size} · {i.unit}
                              <br />
                              Barcode: {i.barcode}
                            </small>
                          </td>
                          <td>
                            {i.batch_number}
                            <small>{i.expiry}</small>
                          </td>
                          <td>{i.on_hand}</td>
                          <td>{i.reserved}</td>
                          <td>
                            {i.damaged} / {i.quarantined}
                          </td>
                          <td>{i.available}</td>
                          <td>
                            {i.needs_reconciliation ? (
                              <Badge value="physical_shortage" />
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
          {view === "outstanding" && retailer && (
            <>
              <div className="page-heading">
                <div>
                  <p className="eyebrow">EXACT SKU. ANOTHER SUPPLIER.</p>
                  <h1>Outstanding procurement</h1>
                  <p className="muted">
                    Review a separate order for unfulfilled quantities.
                    Availability is rechecked on confirmation.
                  </p>
                </div>
              </div>
              {!outstanding.length && (
                <section className="panel empty">
                  No outstanding quantities.
                </section>
              )}
              {outstanding.map((i) => (
                <section className="panel" key={i.id}>
                  <div className="panel-title">
                    <h2>
                      {i.name} {i.strength} · {i.pack_size}
                    </h2>
                    <Badge value="partial" />
                  </div>
                  <p>
                    {i.outstanding} {i.unit}s outstanding from{" "}
                    {short(i.order_id)}
                  </p>
                  {i.alternatives.map((a) => (
                    <div className="alternative" key={a.wholesaler_id}>
                      <div>
                        <strong>{a.supplier}</strong>
                        <p>
                          {a.available} {i.unit}s currently available · exact
                          catalog SKU
                        </p>
                      </div>
                      <button
                        className="secondary"
                        onClick={() =>
                          newOrder(
                            `I need ${i.outstanding} ${i.unit}s of ${i.name} ${i.strength} ${i.pack_size}.`,
                            a.wholesaler_id,
                          )
                        }
                      >
                        Review separate order
                      </button>
                    </div>
                  ))}
                  {!i.alternatives.length && (
                    <p className="muted">
                      No eligible exact-SKU stock at another connected supplier.
                    </p>
                  )}
                </section>
              ))}
            </>
          )}
          {view === "notifications" && (
            <>
              <div className="page-heading">
                <div>
                  <p className="eyebrow">PERSISTENT ORDER UPDATES</p>
                  <h1>Notifications</h1>
                </div>
              </div>
              <section className="panel">
                {notifications.map((n) => (
                  <div className="notification" key={n.id}>
                    <div className="panel-title">
                      <Badge value={n.kind} />
                      <small>{date(n.at)}</small>
                    </div>
                    <p>{n.message}</p>
                    <button
                      className="text-button"
                      onClick={() => task(() => openOrder(n.order_id))}
                    >
                      Review {short(n.order_id)}
                    </button>
                  </div>
                ))}
                {!notifications.length && (
                  <div className="empty">No notifications yet.</div>
                )}
              </section>
            </>
          )}
          {view === "analytics" && analytics && (
            <>
              <div className="page-heading">
                <div>
                  <p className="eyebrow">MEASURED FROM YOUR RECORDS</p>
                  <h1>Transaction integrity</h1>
                  <p className="muted">{analytics.dataset}</p>
                </div>
              </div>
              <div className="stats">
                <Metric label="Total orders" value={analytics.total_orders} />
                <Metric
                  label="Finalized order fill rate"
                  value={
                    analytics.fill_rate === null
                      ? "—"
                      : `${(analytics.fill_rate * 100).toFixed(1)}%`
                  }
                />
                <Metric
                  label="Verified invoice value"
                  value={money(analytics.verified_invoice_value_paise)}
                />
                <Metric
                  label="Goods excluded from billing"
                  value={money(analytics.potential_overbilling_prevented_paise)}
                />
                <Metric
                  label="Known shortage rate"
                  value={
                    analytics.known_shortage_rate === null
                      ? "—"
                      : `${(analytics.known_shortage_rate * 100).toFixed(1)}%`
                  }
                />
                <Metric
                  label="Physical discrepancy rate"
                  value={
                    analytics.physical_stock_discrepancy_rate === null
                      ? "—"
                      : `${(analytics.physical_stock_discrepancy_rate * 100).toFixed(1)}%`
                  }
                />
                <Metric
                  label="Packing discrepancies"
                  value={analytics.packing_discrepancies}
                />
                <Metric
                  label="Delivery dispute rate"
                  value={
                    analytics.delivery_dispute_rate === null
                      ? "—"
                      : `${(analytics.delivery_dispute_rate * 100).toFixed(1)}%`
                  }
                />
                <Metric
                  label="Mean shortage notice delay"
                  value={
                    analytics.shortage_notification_latency_ms === null
                      ? "—"
                      : `${(analytics.shortage_notification_latency_ms / 1000).toFixed(2)} s`
                  }
                  detail="Measured from order creation"
                />
              </div>
            </>
          )}
          <footer>
            DealProof — Speak. Verify. Fulfil.{" "}
            <span>
              Production use requires pharmaceutical, tax, licensing, privacy
              and invoicing review.
            </span>
          </footer>
        </main>
      </div>
    </div>
  );
}
function Metric({ label, value, detail }) {
  return (
    <section className="metric">
      <p>{label}</p>
      <strong>{value}</strong>
      {detail && <small>{detail}</small>}
    </section>
  );
}
createRoot(document.getElementById("root")).render(<App />);
