import PurchaseOrderLedger, {
  orderReference,
  istDate,
  proposalTotals,
  RupeeInput,
} from "./PurchaseOrderLedger.jsx";
import { formatMoney } from "../../shared/money.js";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import VoiceField from "./VoiceField.jsx";
import {
  languageChoices,
  translate,
  notificationText,
} from "../../shared/localization.js";
import { voiceLocale } from "./voiceLocale.js";
import "./style.css";
import "./procurement.css";
const money = formatMoney;
const requestKey = () => crypto.randomUUID();
const storage = {
  get() {
    try {
      return JSON.parse(sessionStorage.getItem("dealproof-session"));
    } catch {
      return null;
    }
  },
  set(value) {
    try {
      value
        ? sessionStorage.setItem("dealproof-session", JSON.stringify(value))
        : sessionStorage.removeItem("dealproof-session");
    } catch {}
  },
};
function LanguageSelect({ value, onChange, label }) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {languageChoices.map((l) => (
          <option key={l.id} value={l.id}>
            {l.label}
          </option>
        ))}
      </select>
    </label>
  );
}
function ReadBack({ text, language }) {
  const [notice, setNotice] = useState(""),
    [playing, setPlaying] = useState(false);
  const utterance = useRef(null),
    t = (key) => translate(language, key);
  useEffect(() => {
    setPlaying(false);
    return () => {
      utterance.current = null;
      window.speechSynthesis?.cancel();
    };
  }, [text, language]);
  return (
    <div className="actions">
      <button
        className="secondary"
        onClick={() => {
          const synth = window.speechSynthesis;
          if (playing) {
            synth?.cancel();
            utterance.current = null;
            setPlaying(false);
            return;
          }
          if (!synth) return setNotice(t("no_voice"));
          const locale = voiceLocale(language).browserTag;
          const voice = synth
            .getVoices()
            .find((value) =>
              value.lang.toLowerCase().startsWith(locale.slice(0, 2)),
            );
          if (!voice) return setNotice(t("no_voice"));
          synth.cancel();
          const next = new SpeechSynthesisUtterance(text);
          utterance.current = next;
          next.lang = locale;
          next.voice = voice;
          next.onend = () => {
            if (utterance.current === next) {
              setPlaying(false);
              utterance.current = null;
            }
          };
          next.onerror = () => {
            if (utterance.current === next) {
              setPlaying(false);
              utterance.current = null;
              setNotice(t("no_voice"));
            }
          };
          try {
            synth.speak(next);
            setPlaying(true);
            setNotice("");
          } catch {
            setPlaying(false);
            setNotice(t("no_voice"));
          }
        }}
      >
        {t(playing ? "stop_audio" : "read_back")}
      </button>
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}

function App() {
  const [session, setSession] = useState(storage.get),
    [validated, setValidated] = useState(false);
  const [demo, setDemo] = useState({ enabled: false }),
    [view, setView] = useState("overview"),
    [menu, setMenu] = useState(false);
  const [orders, setOrders] = useState([]),
    [notifications, setNotifications] = useState([]),
    [suppliers, setSuppliers] = useState([]),
    [catalog, setCatalog] = useState([]),
    [packs, setPacks] = useState([]);
  const [order, setOrder] = useState(null),
    [shortages, setShortages] = useState([]),
    [stock, setStock] = useState([]),
    [ledger, setLedger] = useState(null),
    [alternative, setAlternative] = useState(null),
    [prefill, setPrefill] = useState(null),
    [voiceStats, setVoiceStats] = useState(null),
    [reorderPlan, setReorderPlan] = useState(null),
    [expiryAlerts, setExpiryAlerts] = useState(null),
    [supplierScores, setSupplierScores] = useState(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [onboarding, setOnboarding] = useState("en");
  const language = session?.user.preferred_language ?? "en",
    t = (key) => translate(language, key),
    retailer = session?.user.role === "retailer";
  const token = session?.token;
  const activeToken = useRef(token);
  activeToken.current = token;
  const resetWorkspace = useCallback(() => {
    setValidated(false);
    setOrders([]);
    setNotifications([]);
    setOrder(null);
    setShortages([]);
    setStock([]);
    setLedger(null);
    setAlternative(null);
    setPrefill(null);
    setVoiceStats(null);
    setReorderPlan(null);
    setExpiryAlerts(null);
    setSupplierScores(null);
    setView("overview");
  }, []);
  const api = useCallback(
    async (path, body, method) => {
      const res = await fetch(`/api${path}`, {
        method: method || (body === undefined ? "GET" : "POST"),
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = await res.json();
      if (
        path !== "/login" &&
        path !== "/demo-config" &&
        token !== activeToken.current
      ) {
        throw Error("Session changed; retry in the current account");
      }
      if (!res.ok) {
        if (res.status === 401 && path !== "/login") {
          storage.set(null);
          setSession(null);
          resetWorkspace();
        }
        throw Error(data.error || "Request failed");
      }
      return data;
    },
    [token],
  );
  useEffect(() => {
    api("/demo-config")
      .then(setDemo)
      .catch((e) => setError(e.message));
  }, [api]);
  const refresh = useCallback(async () => {
    if (!token) return;
    const isRetailer = session?.user?.role === "retailer";
    const [o, n, vs, ss, roleInsight] = await Promise.all([
      api("/orders"),
      api("/notifications"),
      api("/voice-stats").catch(() => null),
      api("/supplier-scores").catch(() => null),
      (isRetailer ? api("/reorder-suggestions") : api("/expiry-alerts")).catch(() => null),
    ]);
    if (activeToken.current !== token) return;
    setOrders(o);
    setNotifications(n);
    setVoiceStats(vs);
    setSupplierScores(ss);
    if (isRetailer) {
      setReorderPlan(roleInsight);
      setExpiryAlerts(null);
    } else {
      setExpiryAlerts(roleInsight);
      setReorderPlan(null);
    }
  }, [api, token, session?.user?.role]);
  useEffect(() => {
    if (!token) return;
    let alive = true;
    (async () => {
      try {
        const user = await api("/me");
        if (!alive) return;
        setSession((current) => {
          if (!current) return current;
          const next = { ...current, user };
          storage.set(next);
          return next;
        });
        const [s, c, p] = await Promise.all([
          api("/wholesalers"),
          api("/catalog"),
          api("/languages"),
        ]);
        if (!alive) return;
        setSuppliers(s);
        setCatalog(c);
        setPacks(p);
        await refresh();
        if (alive && activeToken.current === token) setValidated(true);
      } catch (e) {
        if (alive) setError(e.message);
      }
    })();
    const timer = setInterval(
      () => refresh().catch((e) => setError(e.message)),
      10000,
    );
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [token, api, refresh]);
  async function task(fn) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function login(email, password) {
    const next = await api("/login", { email, password });
    storage.set(next);
    resetWorkspace();
    setSession(next);
  }
  async function chooseLanguage(value) {
    const user = await api("/me/language", { language_mode: value }, "PUT");
    const next = { ...session, user };
    storage.set(next);
    setSession(next);
    await refresh();
  }
  async function openOrder(id) {
    const data = await api(`/orders/${id}`);
    setOrder(data);
    setView("detail");
    setMenu(false);
  }
  async function navigate(next) {
    setMenu(false);
    setError("");
    await task(async () => {
      if (next === "unavailable") setShortages(await api("/unavailable"));
      if (next === "inventory") {
        const [inv, exp] = await Promise.all([
          api("/inventory"),
          api("/expiry-alerts").catch(() => null),
        ]);
        setStock(inv);
        setExpiryAlerts(exp);
      }
      if (next === "ledger") setLedger(await api("/ledger"));
      if (next === "notifications")
        setNotifications(await api("/notifications"));
      if (next === "new_order") {
        setAlternative(null);
        setPrefill(null);
      }
      setView(next);
    });
  }
  async function markRead(ids) {
    if (ids.length) {
      const capturedIds = [...new Set(ids)];
      for (let start = 0; start < capturedIds.length; start += 200) {
        await api("/notifications/read", {
          ids: capturedIds.slice(start, start + 200),
        });
      }
      await refresh();
    }
  }
  if (!session)
    return (
      <main className="login">
        <section className="login-story">
          <div className="brand">
            <span className="brand-mark">D</span>DealProof
          </div>
          <p className="eyebrow">SPEAK. VERIFY. FULFIL.</p>
          <h1>
            Speak in your language.
            <br />
            <em>Verify every order.</em>
          </h1>
          <p>Trade across language barriers. Pay only for agreed quantities.</p>
          <small>
            B2B pharmacy procurement · Illustrative demo data · No external API
            keys
          </small>
        </section>
        <section className="login-form">
          <h2>Welcome to DealProof</h2>
          <p>Retailer or Distributor sign in</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              task(() => login(data.get("email"), data.get("password")));
            }}
          >
            <label>
              Email
              <input
                type="email"
                name="email"
                required
                autoComplete="username"
              />
            </label>
            <label>
              Password
              <input
                type="password"
                name="password"
                required
                autoComplete="current-password"
              />
            </label>
            <button disabled={busy}>Sign in</button>
          </form>
          {demo.enabled && (
            <details>
              <summary>Demo access · illustrative data</summary>
              {demo.accounts.map((account) => (
                <button
                  className="secondary"
                  disabled={busy}
                  key={account.role}
                  onClick={() =>
                    task(() => login(account.email, account.password))
                  }
                >
                  Try {account.role} demo
                </button>
              ))}
              <p>Demo password: {demo.accounts[0]?.password}</p>
            </details>
          )}
          {error && <p role="alert">{error}</p>}
        </section>
      </main>
    );
  if (!validated)
    return (
      <main className="panel">
        <p role="status">Checking session and loading workspace…</p>
        {error && <p role="alert">{error}</p>}
        <button
          onClick={() => {
            storage.set(null);
            setSession(null);
          }}
        >
          Return to sign in
        </button>
      </main>
    );
  const nav = [
    "overview",
    ...(retailer ? ["new_order"] : ["inventory"]),
    retailer ? "orders" : "incoming",
    ...(retailer ? ["unavailable"] : []),
    "notifications",
    "ledger",
  ];
  return (
    <div className="commercial-app">
      <aside className={`sidebar ${menu ? "mobile-open" : ""}`}>
        <div className="brand">
          <span className="brand-mark">D</span>DealProof
        </div>
        <div className="workspace">
          <small>{t(session.user.role)}</small>
          <strong>{session.user.email}</strong>
        </div>
        <nav>
          {nav.map((item) => (
            <button
              key={item}
              onClick={() => navigate(item)}
              className={view === item ? "active" : ""}
            >
              {t(item)}
              {item === "notifications" &&
                notifications.some((n) => n.unread) && (
                  <span>{notifications.filter((n) => n.unread).length}</span>
                )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          Speak. Verify. Fulfil.<small>{t("no_substitution")}</small>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <button
            className="secondary mobile-menu"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            ☰ Menu
          </button>
          <LanguageSelect
            value={language}
            onChange={(value) => task(() => chooseLanguage(value))}
            label={t("interface_language")}
          />
          <button
            className="secondary"
            onClick={() => {
              window.speechSynthesis?.cancel();
              storage.set(null);
              setSession(null);
              resetWorkspace();
            }}
          >
            {t("signout")}
          </button>
        </header>
        {demo.enabled && session && (
          <div className="demo-role-bar" style={{
            display: "flex", gap: "0.5rem", alignItems: "center",
            padding: "0.5rem 1rem", background: "linear-gradient(90deg, #f0f9ff, #e0f2fe)",
            borderBottom: "1px solid #bae6fd", fontSize: "0.85rem", flexWrap: "wrap"
          }}>
            <span style={{ fontWeight: 600, color: "#0369a1" }}>🎭 Demo Quick-Switch:</span>
            {demo.accounts?.map((acc) => (
              <button
                key={acc.email}
                className={session.user.email === acc.email ? "primary" : "secondary"}
                style={{ padding: "0.25rem 0.75rem", fontSize: "0.8rem", borderRadius: "1rem" }}
                disabled={busy || session.user.email === acc.email}
                onClick={() => task(() => login(acc.email, acc.password || "demo"))}
              >
                {acc.role === "retailer" ? "🏪 Retailer" : "🏭 Distributor"} · {acc.email}
                {session.user.email === acc.email && " ✓"}
              </button>
            ))}
          </div>
        )}
        <main className="content">
          <div className="voice-status-info" style={{
            padding: "0.5rem 1rem", margin: "0 0 0.5rem 0", borderRadius: "0.5rem",
            background: "linear-gradient(135deg, #ecfdf5, #f0fdf4)",
            border: "1px solid #86efac", fontSize: "0.82rem", color: "#166534"
          }}>
            🎤 <strong>Voice-First:</strong> Dictate orders in English, Hindi, Hinglish, or Kannada using{" "}
            <strong>Wispr Flow</strong>, browser mic, or typing. All trades settle in one canonical English ledger.
            {!window.isSecureContext && (
              <span style={{ color: "#b91c1c", marginLeft: "0.5rem" }}>
                ⚠️ Browser mic needs HTTPS. Use Wispr Flow desktop or type.
              </span>
            )}
          </div>
          <p className="prototype">
            {demo.enabled
              ? t("keyless")
              : "Pharmacy procurement · Exact SKU verification"}
          </p>
          {busy && <p role="status">{t("processing")}</p>}
          {error && (
            <div className="alert error" role="alert">
              {t("error")}
              <br />
              <span lang="en">Details (English fallback): {error}</span>
            </div>
          )}
          {!session.user.preferred_language ? (
            <section className="panel">
              <h1>{t("choose_language")}</h1>
              <LanguageSelect
                value={onboarding}
                onChange={setOnboarding}
                label="Choose your interface language"
              />
              <button
                disabled={busy}
                onClick={() => task(() => chooseLanguage(onboarding))}
              >
                {t("save")}
              </button>
              <p>
                Language templates are experimental and need fluent-speaker
                review.
              </p>
            </section>
          ) : (
            <>
              {view === "overview" && (
                <>
                  <div className="page-heading">
                    <div>
                      <p className="eyebrow">SPEAK. VERIFY. FULFIL.</p>
                      <h1>{t("overview")}</h1>
                      <p>{t("review")}</p>
                    </div>
                  </div>
                  <div className="panel">
                    <h2>{t(retailer ? "orders" : "incoming")}</h2>
                    <p>
                      {orders.length} orders ·{" "}
                      {notifications.filter((n) => n.unread).length} unread
                    </p>
                    <button
                      onClick={() =>
                        navigate(retailer ? "new_order" : "incoming")
                      }
                    >
                      {t(retailer ? "new_order" : "incoming")}
                    </button>
                  </div>
                  {voiceStats && (
                    <section className="panel">
                      <h2>Voice &amp; Ledger Telemetry</h2>
                      <p>
                        Voice orders: {voiceStats.voice_orders}/
                        {voiceStats.captured_orders} ({voiceStats.voice_percentage}
                        %) · Multilingual: {voiceStats.multilingual_orders} ·
                        Hash-chained receipts: {voiceStats.hash_chained_orders}
                      </p>
                      <small>{voiceStats.insight}</small>
                    </section>
                  )}
                  {retailer && reorderPlan?.suggestions?.length > 0 && (
                    <section className="panel">
                      <h2>Smart Reorder Suggestions</h2>
                      <p>{reorderPlan.message}</p>
                      {reorderPlan.suggestions.slice(0, 3).map((item) => (
                        <div key={item.product_id} className="draft-line">
                          <strong>
                            {item.name} {item.strength}
                          </strong>{" "}
                          · Avg {item.avg_quantity} {item.unit} ({item.urgency})
                          <br />
                          <small>
                            {item.last_wholesaler}:{" "}
                            {item.last_wholesaler_available} {item.unit} in
                            stock
                            {item.best_alternative
                              ? ` · Alt: ${item.best_alternative.wholesaler_name} (${item.best_alternative.available} ${item.unit})`
                              : ""}
                          </small>
                          <div>
                            <button
                              className="secondary"
                              disabled={busy}
                              onClick={() => {
                                setAlternative(null);
                                setPrefill({
                                  supplierId:
                                    item.best_alternative?.wholesaler_id ??
                                    item.last_wholesaler_id,
                                  transcript: item.suggested_text,
                                });
                                setView("new_order");
                              }}
                            >
                              Fill in voice order ({item.suggested_text})
                            </button>
                          </div>
                        </div>
                      ))}
                    </section>
                  )}
                  {!retailer && expiryAlerts && (
                    <section className="panel">
                      <h2>Shelf-Life &amp; FEFO Compliance</h2>
                      <p>{expiryAlerts.message}</p>
                      <button
                        className="secondary"
                        onClick={() => navigate("inventory")}
                      >
                        {t("inventory")}
                      </button>
                    </section>
                  )}
                  {supplierScores?.wholesalers?.length > 0 && (
                    <section className="panel">
                      <h2>Supplier Stock Readiness</h2>
                      {supplierScores.wholesalers.map((w) => (
                        <p key={w.wholesaler_id}>
                          <strong>{w.name}</strong> ·{" "}
                          {w.in_stock_skus}/{w.listed_skus} SKUs in stock (
                          {w.catalog_coverage_pct}%)
                          {w.fill_rate_pct !== null
                            ? ` · Fill rate: ${w.fill_rate_pct}%`
                            : ""}
                        </p>
                      ))}
                    </section>
                  )}
                  <OrderList
                    orders={orders.slice(0, 5)}
                    t={t}
                    open={(id) => task(() => openOrder(id))}
                  />
                </>
              )}
              {["orders", "incoming"].includes(view) && (
                <>
                  <h1>{t(view)}</h1>
                  <OrderList
                    orders={orders}
                    t={t}
                    open={(id) => task(() => openOrder(id))}
                  />
                </>
              )}
              {view === "new_order" && (
                <NewOrder
                  key={
                    alternative
                      ? `${alternative.source_order_id}-${alternative.product_id}`
                      : prefill
                        ? `${prefill.supplierId}-${prefill.transcript}`
                        : "new"
                  }
                  {...{
                    api,
                    catalog,
                    suppliers,
                    packs,
                    language,
                    t,
                    busy,
                    task,
                    alternative,
                    prefill,
                  }}
                  onSubmitted={async (data) => {
                    setOrder(data);
                    setView("detail");
                    await refresh();
                  }}
                />
              )}
              {view === "detail" && order && (
                <OrderDetail
                  key={`${order.id}-${order.version}`}
                  {...{ order, api, language, t, retailer, busy, task }}
                  knownOrderIds={orders.map((item) => item.id)}
                  onUpdate={async (data) => {
                    setOrder(data);
                    await refresh();
                  }}
                />
              )}
              {view === "notifications" && (
                <NotificationPage
                  {...{ notifications, t }}
                  mark={(ids) => task(() => markRead(ids))}
                  open={(id) => task(() => openOrder(id))}
                />
              )}
              {view === "unavailable" && (
                <>
                  <h1>{t("unavailable")}</h1>
                  <p>
                    Medicines from your orders that the original distributor
                    could not supply.
                  </p>
                  {!shortages.length && <p>{t("empty")}</p>}
                  {shortages.map((item) => (
                    <section
                      className="panel"
                      key={`${item.source_order_id}-${item.product_id}`}
                    >
                      <h2>
                        {item.name} {item.strength}
                      </h2>
                      <p>
                        {item.sku} · {item.product_id} · {item.pack_size} ·{" "}
                        {item.unit}
                      </p>
                      <p>
                        {t("requested")}: {item.requested} ·{" "}
                        {t("confirmed_quantity")}: {item.proposed} ·{" "}
                        {t("shortage")}: {item.shortage}
                      </p>
                      <p>
                        Original distributor:{" "}
                        {
                          suppliers.find(
                            (s) => s.id === item.original_distributor,
                          )?.name
                        }{" "}
                        · {item.source_order_id}
                      </p>
                      <p>
                        Pending alternative orders: {item.pending} · Accepted
                        coverage: {item.accepted} · Unresolved:{" "}
                        {item.unresolved}
                      </p>
                      {item.alternatives.map((s) => (
                        <div key={s.id} className="alternative">
                          <p>
                            {s.name} · {t("available")}: {s.available} ·{" "}
                            {money(s.price_paise)} / {item.unit}
                          </p>
                          <button
                            className="secondary"
                            disabled={busy || !item.unresolved}
                            onClick={() => {
                              setAlternative({ ...item, supplier: s });
                              setView("new_order");
                            }}
                          >
                            Review separate order for{" "}
                            {Math.min(item.unresolved, s.available)} {item.unit}
                          </button>
                        </div>
                      ))}
                    </section>
                  ))}
                </>
              )}
              {view === "inventory" && (
                <Inventory
                  {...{ stock, api, t, task, busy, expiryAlerts }}
                  onUpdate={async (nextStock) => {
                    setStock(nextStock);
                    setExpiryAlerts(await api("/expiry-alerts").catch(() => null));
                  }}
                />
              )}
              {view === "ledger" && ledger && (
                <section lang="en">
                  <h1>English Ledger</h1>
                  <p>{ledger.payment_status}</p>
                  {ledger.entries.map((entry) => (
                    <section className="panel" key={entry.id}>
                      <h2>{entry.id}</h2>
                      <p>
                        Version {entry.version ?? "historical"} · {entry.status}
                      </p>
                      {entry.historical ? (
                        <p>
                          Historical workflow record; original quantities
                          retained.
                        </p>
                      ) : (
                        <>
                          <Lines
                            items={entry.items}
                            t={(key) => translate("en", key)}
                          />
                          <p>
                            Payable: {money(entry.total_paise)} · Tax: INR 0.00
                          </p>
                          <details>
                            <summary>Immutable commercial versions</summary>
                            <pre>{JSON.stringify(entry.history, null, 2)}</pre>
                          </details>
                        </>
                      )}
                    </section>
                  ))}
                </section>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
function OrderList({ orders, t, open }) {
  return (
    <div>
      {!orders.length && <p>{t("empty")}</p>}
      {orders.map((order) => (
        <section className="panel order-card" key={order.id}>
          <div>
            <strong title={order.id}>
              {orderReference(
                order.id,
                orders.map((item) => item.id),
              )}
            </strong>
            <p>
              {t(order.status)} · v{order.version ?? "historical"}
            </p>
            <small>{istDate(order.created_at)}</small>
          </div>
          <button className="secondary" onClick={() => open(order.id)}>
            {t("open_order")}
          </button>
        </section>
      ))}
    </div>
  );
}
function Lines({ items, t }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {[
              "medicine_sku",
              "requested",
              "proposed",
              "shortage",
              "unit_pack",
              "price",
              "line_payable",
            ].map((k) => (
              <th key={k}>{t(k)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map((i) => (
            <tr key={i.product_id}>
              <td>
                {i.name} {i.strength}
                <br />
                <small>
                  {i.product_id} · {i.sku}
                </small>
              </td>
              <td>{i.requested}</td>
              <td>{i.proposed}</td>
              <td>{i.shortage}</td>
              <td>
                {i.unit} · {i.pack_size}
              </td>
              <td>{money(i.price_paise)}</td>
              <td>{money(i.proposed * i.price_paise)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function NewOrder({
  api,
  catalog,
  suppliers,
  packs,
  language,
  t,
  busy,
  task,
  alternative,
  prefill,
  onSubmitted,
}) {
  const [supplier, setSupplier] = useState(
    alternative?.supplier.id ?? prefill?.supplierId ?? suppliers[0]?.id ?? "",
  );
  const [mode, setMode] = useState(language),
    [text, setText] = useState(prefill?.transcript ?? ""),
    [source, setSource] = useState("typed"),
    [recording, setRecording] = useState(false);
  const [draft, setDraft] = useState(null),
    [rows, setRows] = useState([]),
    [listings, setListings] = useState([]),
    [address, setAddress] = useState(""),
    [notes, setNotes] = useState(""),
    [reviewed, setReviewed] = useState(false),
    [base, setBase] = useState("");
  const key = useRef(requestKey());
  useEffect(() => {
    let alive = true;
    api(`/inventory?wholesaler_id=${encodeURIComponent(supplier)}`)
      .then((data) => {
        if (alive) setListings(data);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [api, supplier]);
  useEffect(() => {
    if (alternative) {
      const product = catalog.find((p) => p.id === alternative.product_id);
      setRows([
        {
          ...product,
          product_id: product.id,
          product_name: product.name,
          quantity: Math.min(
            alternative.unresolved,
            alternative.supplier.available,
          ),
          unit: product.unit,
        },
      ]);
      setText(`Shortage order for ${alternative.name} ${alternative.strength}`);
      setDraft({ issues: [] });
    }
  }, [alternative, catalog]);
  const listing = (product) => listings.find((l) => l.product_id === product);
  const change = (index, patch) => {
    setRows((current) =>
      current.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
    setReviewed(false);
    key.current = requestKey();
  };
  const valid =
    rows.length > 0 &&
    rows.every(
      (row) =>
        row.product_id &&
        Number.isInteger(row.quantity) &&
        row.quantity > 0 &&
        row.unit === catalog.find((p) => p.id === row.product_id)?.unit &&
        listing(row.product_id),
    );
  return (
    <section>
      <h1>{t("new_order")}</h1>
      <p>{t("review")}</p>
      <label>
        {t("supplier")}
        <select
          disabled={Boolean(alternative)}
          value={supplier}
          onChange={(e) => {
            setSupplier(e.target.value);
            setReviewed(false);
            key.current = requestKey();
          }}
        >
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <LanguageSelect value={mode} onChange={setMode} label={t("language")} />
      <p>
        {packs.find((p) => p.id === mode)?.readiness ?? "Experimental"} ·
        Authored grammar, not measured speech accuracy.
      </p>
      <VoiceField
        label={t("transcript")}
        value={text}
        languageMode={mode}
        interfaceLanguage={language}
        disabled={busy}
        onRecordingChange={setRecording}
        onChange={(value, origin) => {
          setText(value);
          setSource(origin);
          setReviewed(false);
        }}
      />
      <details>
        <summary>Clearly labelled sample transcript</summary>
        <button
          className="secondary"
          onClick={() => {
            setText(
              packs.find((p) => p.id === mode)?.exampleTranscript ??
                "Dolo 650, twenty strips",
            );
            setSource("sample-phrase");
            setReviewed(false);
          }}
        >
          Use authored sample (not live speech)
        </button>
      </details>
      <label>
        Previous order ID (only for an explicit reorder)
        <input value={base} onChange={(e) => setBase(e.target.value)} />
      </label>
      <button
        disabled={busy || recording || !text.trim()}
        onClick={() =>
          task(async () => {
            const data = await api("/extract", {
              transcript: text,
              language_mode: mode,
              wholesaler_id: supplier,
              ...(base ? { base_order_id: base } : {}),
            });
            setDraft(data);
            setRows(
              data.items.filter(
                (_, index) =>
                  !(data.removals ?? []).some((r) => r.index === index),
              ),
            );
            setReviewed(false);
            key.current = requestKey();
          })
        }
      >
        {t("extract")}
      </button>
      {draft && (
        <section className="panel">
          <h2>{t("review")}</h2>
          {draft.issues?.length > 0 && (
            <div role="alert">
              <p>{t("clarify")}</p>
              {draft.issues.map((issue, i) => (
                <p key={i}>
                  Flagged unparsed text: {issue.phrase}
                  <br />
                  English fallback: {issue.question}
                </p>
              ))}
              <p>
                Unparsed fragments do not create lines. Correct the transcript
                and extract again.
              </p>
            </div>
          )}
          {rows.map((row, index) => (
            <div className="draft-line" key={index}>
              <label>
                {t("exact_medicine")}
                <select
                  value={row.product_id ?? ""}
                  onChange={(e) => {
                    const p = catalog.find((p) => p.id === e.target.value);
                    change(index, {
                      ...p,
                      product_id: p?.id,
                      product_name: p?.name,
                      unit: p?.unit,
                      clarification_required: false,
                    });
                  }}
                >
                  <option value="">{t("choose_sku")}</option>
                  {catalog.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.strength} · {p.pack_size} · {p.id}
                    </option>
                  ))}
                </select>
              </label>
              {row.why_asked && (
                <p role="alert">
                  {t("clarify")} {row.why_asked}
                </p>
              )}
              {row.clarification_required && (
                <p>
                  {t("clarify")} {row.clarification_question}
                </p>
              )}
              <label>
                {t("requested")}
                <input
                  type="number"
                  min="1"
                  max="1000000"
                  value={row.quantity ?? ""}
                  onChange={(e) =>
                    change(index, {
                      quantity:
                        e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                />
              </label>
              <p>
                {row.unit} · {row.strength} · {row.pack_size}
              </p>
              <p>
                {t("available")}: {listing(row.product_id)?.available ?? 0} ·{" "}
                {money(listing(row.product_id)?.price_paise ?? 0)} / {row.unit}
              </p>
              {row.corrections?.length > 0 && (
                <p>
                  Corrections applied:{" "}
                  {row.corrections
                    .map((c) => `${c.before} → ${c.after}`)
                    .join(", ")}
                </p>
              )}
              <small>Transcript evidence: {row.evidence?.join("; ")}</small>
              <button
                className="secondary"
                onClick={() => {
                  setRows(rows.filter((_, i) => i !== index));
                  setReviewed(false);
                }}
              >
                {t("remove_line")}
              </button>
            </div>
          ))}
          <p>
            {t("estimated")}:{" "}
            {money(
              rows.reduce(
                (n, row) =>
                  n +
                  (row.quantity || 0) *
                    (listing(row.product_id)?.price_paise || 0),
                0,
              ),
            )}
            . {t("stock_recheck")}
          </p>
          <label>
            {t("delivery_address")}
            <input
              maxLength={600}
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                setReviewed(false);
              }}
            />
          </label>
          <label>
            {t("notes")}
            <textarea
              maxLength={2000}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>
          <label className="check-label">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(e) => setReviewed(e.target.checked)}
            />
            {t("intended")}
          </label>
          <button
            disabled={
              busy ||
              recording ||
              !valid ||
              !reviewed ||
              !address.trim() ||
              Boolean(draft.issues?.length)
            }
            onClick={() =>
              task(async () => {
                const data = await api("/orders", {
                  wholesaler_id: supplier,
                  transcript: text,
                  language_mode: mode,
                  source,
                  items: rows.map((row) => ({
                    product_id: row.product_id,
                    quantity: row.quantity,
                    unit: row.unit,
                    price_paise: listing(row.product_id).price_paise,
                  })),
                  idempotency_key: key.current,
                  delivery_address: address,
                  notes,
                  reviewed: true,
                  ...(alternative
                    ? { source_order_id: alternative.source_order_id }
                    : {}),
                });
                await onSubmitted(data);
              })
            }
          >
            {t("submit")}
          </button>
        </section>
      )}
    </section>
  );
}
function OrderDetail({
  order,
  api,
  language,
  t,
  retailer,
  busy,
  task,
  onUpdate,
  knownOrderIds = [],
}) {
  const [proposal, setProposal] = useState(
    order.items.map((i) => ({
      product_id: i.product_id,
      quantity: i.proposed,
      price_paise: Number(i.price_paise),
    })),
  );
  const [availability, setAvailability] = useState(null),
    [text, setText] = useState(""),
    [source, setSource] = useState("typed"),
    [mode, setMode] = useState(language),
    [recording, setRecording] = useState(false),
    [reviewed, setReviewed] = useState(false),
    [adjustment, setAdjustment] = useState(null),
    [shareSlip, setShareSlip] = useState(null),
    [copiedSlip, setCopiedSlip] = useState(false),
    [availabilityError, setAvailabilityError] = useState("");
  const actionKeys = useRef({});
  useEffect(() => {
    if (!retailer)
      api("/inventory")
        .then(setAvailability)
        .catch((error) => setAvailabilityError(error.message));
  }, [api, retailer]);
  const action = (name) =>
    task(async () => {
      actionKeys.current[name] ??= requestKey();
      const data = await api(`/orders/${order.id}/${name}`, {
        version: order.version,
        idempotency_key: actionKeys.current[name],
      });
      await onUpdate(data);
    });
  if (order.historical)
    return (
      <section className="panel">
        <h1>{order.id}</h1>
        <p>
          Historical order · {order.status}. Preserved as read-only; no packing
          workflow is required for new orders.
        </p>
        <pre>{JSON.stringify(order.items, null, 2)}</pre>
      </section>
    );
  const summary = notificationText(
    language,
    {
      awaiting_distributor: "order_submitted",
      awaiting_acceptance: "revised_order",
      confirmed: "order_confirmed",
      dispatched: "order_dispatched",
      delivered: "order_delivered",
      cancelled: "order_cancelled",
      rejected: "order_rejected",
    }[order.status],
    { items: order.items, total_paise: order.total_paise },
  );
  const active = [
    "awaiting_distributor",
    "awaiting_acceptance",
    "confirmed",
  ].includes(order.status);
  const editable = !retailer && active;
  const totals = proposalTotals(order, proposal);
  const invalid =
    !totals ||
    !proposal.some((line) => line.quantity > 0) ||
    proposal.some(
      (line) =>
        line.quantity >
          order.items.find((item) => item.product_id === line.product_id)
            .requested ||
        (editable &&
          availability &&
          line.quantity >
            availability
              .filter((row) => row.product_id === line.product_id)
              .reduce((n, row) => n + row.available, 0) +
              (["awaiting_acceptance", "confirmed"].includes(order.status)
                ? order.items.find(
                    (item) => item.product_id === line.product_id,
                  ).proposed
                : 0)),
    );
  const changeLine = (productId, patch) => {
    setProposal((current) =>
      current.map((line) =>
        line.product_id === productId ? { ...line, ...patch } : line,
      ),
    );
    setReviewed(false);
    actionKeys.current.propose = requestKey();
  };
  return (
    <section className="purchase-order">
      <header className="purchase-order-heading">
        <div>
          <p className="eyebrow">{t("purchase_order")}</p>
          <h1 title={order.id}>{orderReference(order.id, knownOrderIds)}</h1>
          <p>{t(order.status)}</p>
        </div>
        <p className="muted">
          {istDate(order.created_at)}
          <br />
          <small>
            {t("version")} {order.version}
          </small>
        </p>
      </header>
      <div className="purchase-parties">
        {order.parties.map((p) => (
          <div key={p.id}>
            <small>
              {t(p.id === order.retailer_id ? "retailer" : "distributor")}
            </small>
            <strong>{p.name}</strong>
          </div>
        ))}
      </div>
      {order.parties.length >= 2 && (
        <div style={{
          padding: "0.5rem 1rem", margin: "0.5rem 0", borderRadius: "0.5rem",
          background: "linear-gradient(135deg, #fef3c7, #fde68a, #fef3c7)",
          border: "1px solid #f59e0b", fontSize: "0.8rem", color: "#78350f",
          display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap"
        }}>
          <span>🌐</span>
          <strong>Cross-Language Trade:</strong>
          <span>
            {order.parties.map((p) => p.name).join(" ↔ ")}
          </span>
          <span style={{ marginLeft: "auto", fontStyle: "italic" }}>
            Canonical ledger: English · No silent substitutions
          </span>
        </div>
      )}
      {availabilityError && (
        <p role="alert">
          {t("stock_load_error")} {availabilityError}
        </p>
      )}
      <PurchaseOrderLedger
        order={order}
        proposal={proposal}
        availability={availability}
        onChange={changeLine}
        t={t}
        editable={editable}
        disabled={busy || recording}
      />
      {editable && (
        <>
          <section className="panel compact-adjustment">
            <h2>{t("voice_adjustment")}</h2>
            <LanguageSelect
              value={mode}
              onChange={setMode}
              label={t("language")}
            />
            <VoiceField
              label={t("adjustment_transcript")}
              value={text}
              onChange={(value, origin) => {
                setText(value);
                setSource(origin);
                setReviewed(false);
                setAdjustment(null);
              }}
              languageMode={mode}
              interfaceLanguage={language}
              onRecordingChange={setRecording}
              disabled={busy}
            />
            <button
              className="secondary"
              disabled={busy || recording || !text.trim()}
              onClick={() =>
                task(async () => {
                  const result = await api(
                    `/orders/${order.id}/voice-adjustment`,
                    { transcript: text, language_mode: mode },
                  );
                  const item = order.items.find(
                    (item) => item.product_id === result.product_id,
                  );
                  const before = proposal.find(
                    (line) => line.product_id === result.product_id,
                  ).quantity;
                  changeLine(result.product_id, { quantity: result.quantity });
                  setAdjustment({
                    name: item.name,
                    strength: item.strength,
                    unit: item.unit,
                    before,
                    after: result.quantity,
                  });
                })
              }
            >
              {t("preview_adjustment")}
            </button>
            <p className="muted">{t("adjustment_example")}</p>
            {adjustment && (
              <div className="adjustment-preview" role="status">
                <strong>
                  {adjustment.name} {adjustment.strength}
                </strong>
                <p>
                  {t("previous_quantity")}: {adjustment.before}{" "}
                  {adjustment.unit} → {t("proposed")}: {adjustment.after}{" "}
                  {adjustment.unit}
                </p>
                <p>
                  {t("proposed_payable")}: {totals ? money(totals.total) : "—"}
                </p>
                <p>{t("preview_only")}</p>
              </div>
            )}
          </section>
          <p>{t("acceptance_required")}</p>
          <label className="check-label">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(event) => setReviewed(event.target.checked)}
            />
            {t("intended")}
          </label>
          <div className="actions">
            <button
              disabled={
                busy ||
                recording ||
                !reviewed ||
                invalid ||
                availability === null
              }
              onClick={() =>
                task(async () => {
                  actionKeys.current.propose ??= requestKey();
                  await onUpdate(
                    await api(`/orders/${order.id}/propose`, {
                      version: order.version,
                      idempotency_key: actionKeys.current.propose,
                      items: proposal,
                      transcript: text,
                      language_mode: mode,
                      source,
                    }),
                  );
                })
              }
            >
              {t("confirm_available")}
            </button>
            <button
              className="secondary"
              disabled={busy || recording}
              onClick={() => action("reject")}
            >
              {t("reject_order")}
            </button>
          </div>
        </>
      )}
      <details className="purchase-summary">
        <summary>{t("summary_readback")}</summary>
        <pre className="summary-text">{summary}</pre>
        <ReadBack text={summary} language={language} />
      </details>
      <details>
        <summary>{t("original_transcript_notes")}</summary>
        <p>{order.transcript}</p>
        <p>
          {t("notes")}: {order.instructions?.join("; ")}
        </p>
      </details>
      <div className="actions">
        {retailer && order.status === "awaiting_acceptance" && (
          <button disabled={busy} onClick={() => action("accept")}>
            {t("accept")} {order.version}
          </button>
        )}
        {retailer && active && (
          <button
            className="secondary"
            disabled={busy}
            onClick={() => action("cancel")}
          >
            {order.status === "awaiting_acceptance" ? t("reject") : t("cancel")}
          </button>
        )}
        {!retailer && order.status === "confirmed" && (
          <button disabled={busy} onClick={() => action("dispatch")}>
            {t("dispatch")}
          </button>
        )}
        {retailer && order.status === "dispatched" && (
          <button disabled={busy} onClick={() => action("deliver")}>
            {t("deliver")}
          </button>
        )}
        {["confirmed", "dispatched", "delivered"].includes(order.status) && (
          <button
            className="secondary"
            disabled={busy}
            onClick={() =>
              task(async () => {
                const res = await fetch(`/api/orders/${order.id}/summary.pdf`, {
                  headers: { Authorization: `Bearer ${storage.get()?.token}` },
                });
                if (!res.ok)
                  throw Error(
                    "Could not download summary; sign in again if session expired",
                  );
                const url = URL.createObjectURL(await res.blob());
                const link = document.createElement("a");
                link.href = url;
                link.download = `${order.id}-v${order.version}.pdf`;
                link.click();
                URL.revokeObjectURL(url);
              })
            }
          >
            {t("download_summary")}
          </button>
        )}
      </div>
      <details
        onToggle={(e) => {
          if (e.currentTarget.open && !shareSlip) {
            api(`/orders/${order.id}/whatsapp-summary`)
              .then(setShareSlip)
              .catch(() => {});
          }
        }}
      >
        <summary>WhatsApp / SMS Share Slip (bilingual)</summary>
        {shareSlip ? (
          <>
            <pre className="summary-text">{shareSlip.text}</pre>
            <button
              className="secondary"
              type="button"
              onClick={async () => {
                await navigator.clipboard?.writeText(shareSlip.text);
                setCopiedSlip(true);
              }}
            >
              {copiedSlip ? "Copied to clipboard" : "Copy WhatsApp / SMS Slip"}
            </button>
          </>
        ) : (
          <p>Loading formatted commercial slip…</p>
        )}
      </details>
      <details>
        <summary>{t("order_history")}</summary>
        <p>
          {t("order_reference")}: {order.id}
        </p>
        <pre>{JSON.stringify(order.history, null, 2)}</pre>
      </details>
    </section>
  );
}
function NotificationPage({ notifications, t, mark, open }) {
  const initial = useRef(
    notifications.filter((n) => n.unread).map((n) => n.id),
  );
  useEffect(() => {
    if (initial.current.length) mark(initial.current);
  }, []);
  return (
    <section>
      <h1>{t("notifications")}</h1>
      <button
        className="secondary"
        onClick={() =>
          mark(notifications.filter((n) => n.unread).map((n) => n.id))
        }
      >
        {t("notification_read")}
      </button>
      {!notifications.length && <p>{t("empty")}</p>}
      {notifications.map((n) => (
        <article
          key={n.id}
          className={`panel notification ${n.unread ? "unread" : "read"}`}
        >
          <pre>{n.message}</pre>
          <small>{istDate(n.at)}</small>
          {n.original_language_note && (
            <p>Historical message (original English)</p>
          )}
          <button
            className="secondary"
            onClick={async () => {
              await mark([n.id]);
              open(n.order_id);
            }}
          >
            {t("open_order")}
          </button>
        </article>
      ))}
    </section>
  );
}
function Inventory({ stock, api, t, task, busy, expiryAlerts, onUpdate }) {
  const [edits, setEdits] = useState({});
  return (
    <section>
      <h1>{t("inventory")}</h1>
      <p>
        Available = on hand − reserved − damaged − quarantined, only for
        eligible unexpired stock.
      </p>
      {expiryAlerts && (
        <section className="panel">
          <h2>Shelf-Life &amp; Expiry Alerts</h2>
          <p>{expiryAlerts.message}</p>
          {expiryAlerts.alerts?.map((alert) => (
            <p key={alert.inventory_id}>
              <strong>
                {alert.name} {alert.strength}
              </strong>{" "}
              · Batch {alert.batch_number} · Expiry {alert.expiry} (
              {alert.severity}, {alert.days_until_expiry}d) · At risk:{" "}
              {alert.at_risk_quantity} {alert.unit}
            </p>
          ))}
        </section>
      )}
      {stock.map((row) => (
        <section className="panel" key={row.id}>
          <h2>
            {row.name} {row.strength}
          </h2>
          <p>
            {row.product_id} · {row.pack_size} · {row.unit} · Expiry:{" "}
            {row.expiry}
          </p>
          <p>
            {t("available")}: {row.available} · Reserved: {row.reserved} ·
            Damaged: {row.damaged} · Quarantined: {row.quarantined}
          </p>
          <label>
            {t("on_hand")}
            <input
              type="number"
              min="0"
              value={edits[row.id]?.on_hand ?? row.on_hand}
              onChange={(e) =>
                setEdits({
                  ...edits,
                  [row.id]: {
                    ...edits[row.id],
                    on_hand: Number(e.target.value),
                  },
                })
              }
            />
          </label>
          <label>
            {t("unit_price_rupees")}
            <div className="rupee-input">
              <span aria-hidden="true">₹</span>
              <RupeeInput
                value={Number(row.price_paise)}
                label={`${t("unit_price_rupees")} · ${row.name} ${row.strength}`}
                disabled={busy}
                onChange={(value) =>
                  setEdits({
                    ...edits,
                    [row.id]: { ...edits[row.id], price_paise: value },
                  })
                }
              />
            </div>
          </label>
          <label>
            {t("adjustment_reason")}
            <input
              value={edits[row.id]?.reason ?? ""}
              onChange={(e) =>
                setEdits({
                  ...edits,
                  [row.id]: { ...edits[row.id], reason: e.target.value },
                })
              }
            />
          </label>
          <button
            disabled={
              busy ||
              edits[row.id]?.price_paise === null ||
              !edits[row.id]?.reason?.trim()
            }
            onClick={() =>
              task(async () => {
                await api(
                  `/inventory/${row.id}`,
                  {
                    on_hand: edits[row.id]?.on_hand ?? row.on_hand,
                    price_paise: Number(
                      edits[row.id]?.price_paise ?? row.price_paise,
                    ),
                    reason: edits[row.id].reason,
                  },
                  "PUT",
                );
                onUpdate(await api("/inventory"));
                setEdits({});
              })
            }
          >
            {t("save_inventory")}
          </button>
        </section>
      ))}
    </section>
  );
}
createRoot(document.getElementById("root")).render(<App />);
