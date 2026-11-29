"""DealProof: keyless rule-based extraction, Decimal money, immutable versions, two-party approval."""
import hashlib, json, os, re, secrets, sqlite3
from datetime import datetime, timezone
from decimal import Decimal as D, ROUND_HALF_UP, InvalidOperation
from contextlib import closing
from pathlib import Path
from fastapi import FastAPI, HTTPException, Header
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import ai

DB = os.getenv("DB_PATH", "dealproof.db")
LABEL = {"product": "Product", "qty": "Quantity", "price": "Unit price (Rs.)", "transport": "Transport (Rs.)",
         "advance": "Advance (%)", "delivery": "Delivery date", "address": "Delivery address", "balance": "Balance due"}
ASK = {"product": "Which product is being ordered?", "qty": "How many pieces in total?",
       "price": "What is the unit price in rupees?", "transport": "What are the transport charges in rupees? Say free if none.",
       "advance": "What percent is the advance? Say half for 50%.", "delivery": "What is the exact delivery date?",
       "address": "What is the delivery address?", "balance": "When is the balance payment due?"}
NUM = {"qty", "price", "transport", "advance"}
MONTH = "jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec"
now = lambda: datetime.now(timezone.utc).isoformat(timespec="seconds")
NUMBER = r"[+-]?\d(?:[\d,]*\d)?(?:\.\d+)?(?!\w|[.,]\d)"
UNCLEAR = r"\b(?:unknown|not sure|unsure|tbd|not decided|not confirmed|maybe|don't know)\b"


def parse_val(k, raw):
    raw = raw.strip()
    if not raw or len(raw) > 500 or re.search(UNCLEAR, raw, re.I) or re.fullmatch(r"later|soon|eventually", raw, re.I):
        return None
    if k not in NUM:
        if k == "delivery":
            value = re.sub(r"(?<=\d)(st|nd|rd|th)\b", "", raw, flags=re.I)
            value = re.sub(r"^(?:delivery(?:\s+date)?\s*:?\s*|on\s+)", "", value, flags=re.I).strip().rstrip(".")
            value = re.sub(r"\s+", " ", value)
            formats = ("%d/%m/%Y", "%d-%m-%Y", "%d/%m/%y", "%d-%m-%y", "%Y-%m-%d",
                       "%d %B %Y", "%d %b %Y", "%B %d, %Y", "%b %d, %Y", "%B %d %Y", "%b %d %Y",
                       "%d/%m", "%d-%m", "%d %B", "%d %b", "%B %d", "%b %d")
            for fmt in formats:
                try:
                    # Use a leap year when the speaker has not supplied a year.
                    datetime.strptime(value if "%y" in fmt or "%Y" in fmt else value + " 2000",
                                      fmt if "%y" in fmt or "%Y" in fmt else fmt + " %Y")
                    return raw
                except ValueError:
                    pass
            return None
        if k == "balance":
            timing = re.search(
                r"\d+\s*(?:days?|weeks?|months?|ದಿನ)|\b(?:on|after|before|at)\s+(?:the\s+)?(?:delivery|receipt|dispatch|collection)|\b(?:today|tomorrow|immediate(?:ly)?|now|paid|none|no balance|cash on delivery)\b", raw, re.I)
            date_answer = re.sub(r"^(?:balance\s*)?(?:(?:payment\s*)?due\s*)?(?:on\s*)?", "", raw, flags=re.I)
            if not timing and parse_val("delivery", date_answer) is None:
                return None
        return raw
    if k == "transport" and re.fullmatch(r"(?:transport\s+(?:is\s+)?)?(?:free|none|nil|zero|no|ucchita|uchita|ಉಚಿತ)[.!]?", raw, re.I):
        return 0
    if k == "advance" and re.fullmatch(r"(?:half|aadha|adha|ardha|ಅರ್ಧ)(?:\s+(?:advance|payment))?[.!]?", raw, re.I):
        return 50
    matches = list(re.finditer(NUMBER, raw))
    if len(matches) != 1:
        return None
    token = matches[0].group()
    if matches[0].start() and raw[matches[0].start() - 1].isalnum():
        return None
    if len(token) > 24 or not re.fullmatch(r"[+]?\d+(?:\.\d+)?|[+]?(?:\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})*,\d{3})(?:\.\d+)?", token):
        return None
    try:
        value = D(token.replace(",", ""))
        limit = D(100) if k == "advance" else D(10**9) if k == "qty" else D(10**12)
        if not value.is_finite() or value < 0 or value > limit or (k == "qty" and (value == 0 or value != value.to_integral_value())):
            return None
        if k in {"price", "transport", "advance"} and value.as_tuple().exponent < -2:
            return None
        return int(value) if value == value.to_integral_value() else str(value)
    except InvalidOperation:
        return None


def db():
    c = sqlite3.connect(DB)
    c.row_factory = sqlite3.Row
    c.executescript("""create table if not exists orders(id text primary key, text text, buyer text, seller text);
      create table if not exists versions(oid text, n int, fields text, ev text, hint text, why text, at text, primary key(oid,n));
      create table if not exists approvals(oid text, n int, role text, at text, primary key(oid,n,role));
      create table if not exists receipts(oid text, n int, digest text, at text, primary key(oid,n));""")
    if "owner" not in {r[1] for r in c.execute("pragma table_info(orders)")}:
        try:
            c.execute("alter table orders add column owner text")
            c.commit()
        except sqlite3.OperationalError as exc:
            if "duplicate column" not in str(exc):
                c.close()
                raise
    return c


def extract(t):
    f, ev, hint = {}, {}, {}

    def hit(k, pat, fn=lambda m: m.group(1).strip()):
        matches = list(re.finditer(pat, t, re.I))
        if matches:
            m = matches[0]
            f[k], ev[k] = fn(m), m.group(0).strip()
            if len({str(fn(match)) for match in matches}) > 1:
                hint.setdefault("conflicts", {})[k] = "Different values were spoken. " + ASK[k]

    tr = rf"transport(?:\s+charges?)?\s*(?:is|of|:)?\s*(?:rs\.?|₹)?\s*({NUMBER})"
    free_tr = r"(?:free|no)\s+transport|transport\s+(?:is\s+)?(?:free|included)|transport\s+(?:ucchita|uchita|ಉಚಿತ)"
    hit("transport", rf"{tr}|{free_tr}", lambda m: parse_val("transport", m.group(1)) if m.group(1) else 0)
    t2 = re.sub(tr, " ", t, flags=re.I)
    quantities = list(re.finditer(rf"({NUMBER})\s+((?:[a-z]+\s+)?(?:shirts?|sarees?|kurtas?|pants?|jeans|dupattas?|towels?|t-?shirts?|pieces?|pcs|ಶರ್ಟ್(?:ಗಳು)?))", t, re.I))
    if quantities:
        m = quantities[0]
        f["qty"], f["product"], ev["qty"], ev["product"] = parse_val("qty", m.group(1)), m.group(2).strip(), m.group(0), m.group(0)
        if len({str(parse_val("qty", match.group(1))) for match in quantities}) > 1:
            hint.setdefault("conflicts", {})["qty"] = "Different quantities were spoken. " + ASK["qty"]
    prices = list(re.finditer(rf"(?:\brs\.?|₹|\brupees?)\s*({NUMBER})|({NUMBER})\s*(?:rupaye|rupayi|rupai|rupees|ರೂಪಾಯಿ)", t2, re.I))
    if prices:
        m = prices[0]
        f["price"], ev["price"] = parse_val("price", m.group(1) or m.group(2)), m.group(0)
        values = [parse_val("price", p.group(1) or p.group(2)) for p in prices]
        if len(set(map(str, values))) > 1:
            hint.setdefault("conflicts", {})["price"] = "Multiple prices were spoken. " + ASK["price"]
    hit("advance", rf"({NUMBER})\s*(?:%|percent)|\b(?:half|aadha|adha|ardha)\b|ಅರ್ಧ", lambda m: parse_val("advance", m.group(1)) if m.group(1) else 50)
    hit("delivery", rf"(?<![\w/-])(\d{{4}}-\d{{2}}-\d{{2}}|\d{{1,2}}(?:st|nd|rd|th)?\s+(?:{MONTH})[a-z]*(?:\s+\d{{4}})?|\d{{1,2}}[/-]\d{{1,2}}(?:[/-]\d{{2,4}})?)(?![\w/-])")
    m = re.search(r"\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|kal)\b", t, re.I)
    if m and "delivery" not in f:
        hint["delivery"] = m.group(1)
    hit("address", r"(?:(?:address|ವಿಳಾಸ)\s*(?:is|:)?|deliver(?:y|ed)?\s+to|pata\s*:?)\s*(.{4,300}?)(?=\s+on\s+\d|(?<!\b[a-z])(?<!\bSt)(?<!\bRd)(?<!\bDr)\.\s|\.$|$)")
    hit("balance", r"(?:balance|baaki|baki|ಬಾಕಿ)[^.]*", lambda m: m.group(0).strip())
    sizes = [int(x) for x in re.findall(r"(\d+)\s+(?:small|medium|large|xl|xxl)\b", t, re.I)]
    if sizes:
        f["sizes"] = sum(sizes)
    for k in list(f):  # per-field evidence validation: evidence must really be in the transcript
        if k in LABEL and (f[k] is None or parse_val(k, str(f[k])) is None):
            f.pop(k)
            ev.pop(k, None)
        elif k in ev and ev[k].lower() not in t.lower():
            del f[k], ev[k]
    return f, ev, hint


def questions(f, hint):
    q = [{"k": k, "t": (f"You said {hint['delivery']}. " if k == "delivery" and "delivery" in hint else "") + ASK[k]}
         for k in LABEL if k not in f or parse_val(k, str(f[k])) is None]
    if "sizes" in f and "qty" in f and f["sizes"] != f["qty"]:
        q.insert(0, {"k": "qty", "conflict": True,
                     "t": f"The sizes add up to {f['sizes']} but the total quantity is {f['qty']}. What is the correct total quantity?"})
    for k, v in hint.get("llm", {}).items():
        if k in f:
            q.append({"k": k, "conflict": True, "t": f"The rules read {LABEL[k]} as {f[k]} but the AI read {v}. Which is correct?"})
    for k, message in hint.get("conflicts", {}).items():
        q = [x for x in q if x["k"] != k]
        q.append({"k": k, "conflict": True, "t": message})
    return q


def money(f):
    if "qty" not in f or "price" not in f or any(
            parse_val(k, str(f[k])) is None for k in NUM if k in f):
        return None
    goods, known = D(f["qty"]) * D(f["price"]), "transport" in f
    tr = D(f.get("transport", 0))
    adv = (goods + tr) * D(f["advance"]) / 100 if "advance" in f else None
    s = lambda x: None if x is None else str(x.quantize(D("0.01"), ROUND_HALF_UP))
    return {"goods": s(goods), "transport": s(tr) if known else None, "grand": s(goods + tr), "advance": s(adv), "final": known}


def rs(x):
    return "Rs. {:,.2f}".format(D(x))


def texts(n, f, m, status, q):
    s = f"DealProof order, version {n} ({status.replace('_', ' ')})\n{f.get('qty', '?')} x {f.get('product', '?')} at Rs. {f.get('price', '?')} each\n"
    if m:
        pv = "" if m["final"] else " (provisional)"
        s += f"Goods: {rs(m['goods'])}\nTransport: {rs(m['transport']) if m['final'] else 'not confirmed'}\nGrand total: {rs(m['grand'])}{'' if m['final'] else ' + transport'}{pv}\n"
        if m["advance"]:
            s += f"Advance {f['advance']}%: {rs(m['advance'])}{'' if m['final'] else ' + share of transport (provisional)'}\n"
    s += f"Delivery: {f.get('delivery', 'not set')}{', ' + f['address'] if 'address' in f else ''}\nBalance: {f.get('balance', 'not set')}"
    # Speak every term shown in the shareable summary.
    return s, s.replace("Rs.", "rupees").replace("\n", ". ") + (". Still needed: " + ", ".join(LABEL[x["k"]] for x in q) if q else "")


def view(c, oid):
    o = c.execute("select * from orders where id=?", (oid,)).fetchone()
    if not o:
        raise HTTPException(404, "Order not found")
    vs = c.execute("select * from versions where oid=? order by n", (oid,)).fetchall()
    cur = vs[-1]
    f, ev, hint = json.loads(cur["fields"]), json.loads(cur["ev"]), json.loads(cur["hint"])
    ap = {}
    for r in c.execute("select * from approvals where oid=?", (oid,)):
        ap.setdefault(r["n"], {})[r["role"]] = r["at"]
    q, m = questions(f, hint), money(f)
    status = "incomplete" if q else "confirmed" if {"buyer", "seller"} <= set(ap.get(cur["n"], {})) else "awaiting_approval"
    summary, readback = texts(cur["n"], f, m, status, q)
    return {"id": oid, "version": cur["n"], "fields": f, "evidence": ev, "questions": q, "money": m, "status": status,
            "approvals": {r: ap.get(cur["n"], {}).get(r) for r in ("buyer", "seller")},
            "history": [{"n": v["n"], "why": v["why"], "approved": sorted(ap.get(v["n"], {})), "valid": v["n"] == cur["n"]} for v in vs],
            "summary": summary, "readback": readback}


def add_version(c, oid, f, ev, hint, why):
    n = c.execute("select coalesce(max(n),0)+1 from versions where oid=?", (oid,)).fetchone()[0]
    c.execute("insert into versions values(?,?,?,?,?,?,?)", (oid, n, json.dumps(f), json.dumps(ev), json.dumps(hint), why, now()))


def apply(c, oid, k, raw, src):
    c.execute("begin immediate")
    v = c.execute("select * from versions where oid=? order by n desc limit 1", (oid,)).fetchone()
    if v is None:
        raise HTTPException(404, "Order not found")
    if k not in LABEL:
        raise HTTPException(400, "Unknown field")
    val = parse_val(k, raw)
    if val is None:
        messages = {
            "delivery": "Choose a date or enter an exact date, such as 5 December 2026 or 05/12/2026. A weekday alone is not enough.",
            "balance": "Enter when the balance is due: on delivery, in 15 days, immediately, or an exact date such as 05/12/2026.",
            "qty": "Enter a positive whole quantity, such as 50.",
            "price": "Enter a nonnegative unit price with up to two decimal places, such as 350.75.",
            "transport": "Enter the transport amount, such as 500, or free.",
            "advance": "Enter a percentage from 0 to 100, or half.",
        }
        raise HTTPException(422, messages.get(k, "Enter a clear value for " + LABEL[k]))
    f, ev, hint = json.loads(v["fields"]), json.loads(v["ev"]), json.loads(v["hint"])
    resolved = hint.get("llm", {}).pop(k, None) is not None
    resolved = hint.get("conflicts", {}).pop(k, None) is not None or resolved
    resolved = (k == "qty" and "sizes" in f and f["sizes"] != val) or resolved
    if f.get(k) != val or resolved:  # any change creates a new immutable version; earlier approvals stay with their old version
        f[k], ev[k] = val, f"{src}: {raw.strip()}"
        if k == "qty":
            f.pop("sizes", None)
        add_version(c, oid, f, ev, hint, f"{src}: {LABEL[k]} set to {val}")
    out = view(c, oid)
    c.commit()
    return out


class Text(BaseModel):
    text: str = Field(min_length=1, max_length=20000)


class Ans(BaseModel):
    field: str
    value: str = Field(min_length=1, max_length=500)


class Approval(BaseModel):
    version: int = Field(gt=0)


def authorize(c, oid, authorization, owner_only=True):
    o = c.execute("select * from orders where id=?", (oid,)).fetchone()
    if not o:
        raise HTTPException(404, "Order not found")
    token = authorization.removeprefix("Bearer ") if authorization.startswith("Bearer ") else ""
    allowed = [o["owner"]] if owner_only else [o["owner"], o["buyer"], o["seller"]]
    if not token or not any(value and secrets.compare_digest(token, value) for value in allowed):
        raise HTTPException(403, "This action requires the order's private access token")
    return o


app = FastAPI(title="DealProof")


@app.get("/api/mode")
def mode():
    on = bool(os.getenv("GROQ_API_KEY"))
    return {"mode": "ai" if on else "keyless",
            "ai": "LLM extraction with rule-based cross-check (not yet tested against the live API)" if on else "AI mode off",
            "key": "set" if on else "key not set"}


@app.post("/api/orders")
def create(b: Text):
    if not b.text.strip():
        raise HTTPException(422, "Order text is empty")
    oid = secrets.token_hex(16)
    buyer, seller, owner = (secrets.token_urlsafe(32) for _ in range(3))
    f, ev, hint = extract(b.text)
    why = "Created from the spoken order (keyless)"
    g = ai.llm_extract(b.text)
    if g:
        ai.cross_check(b.text, f, ev, hint, g)
        why = "Created from the spoken order (AI mode, cross-checked)"
    # Apply the same validation to AI-derived terms before saving them.
    for k in list(f):
        if k in LABEL:
            value = parse_val(k, str(f[k]))
            if value is None:
                f.pop(k)
                ev.pop(k, None)
            else:
                f[k] = value
    with closing(db()) as c:
        c.execute("insert into orders(id,text,buyer,seller,owner) values(?,?,?,?,?)", (oid, b.text, buyer, seller, owner))
        add_version(c, oid, f, ev, hint, why)
        c.commit()
        return {**view(c, oid), "owner_token": owner, "links": {"buyer": buyer, "seller": seller}}


@app.get("/api/orders/{oid}")
def get_order(oid: str, authorization: str = Header(default="")):
    with closing(db()) as c:
        o = authorize(c, oid, authorization)
        return {**view(c, oid), "links": {"buyer": o["buyer"], "seller": o["seller"]}}


@app.post("/api/orders/{oid}/answer")
def answer(oid: str, b: Ans, authorization: str = Header(default="")):
    with closing(db()) as c:
        authorize(c, oid, authorization)
        return apply(c, oid, b.field, b.value, "Answered")


@app.post("/api/orders/{oid}/correct")
def correct(oid: str, b: Text, authorization: str = Header(default="")):
    # Require an explicit field, except for the existing "make it 60" quantity shorthand.
    patterns = {"transport": r"\btransport(?:\s+charges?)?\b", "advance": r"\badvance\b",
                "delivery": r"\bdelivery(?:\s+date)?\b", "address": r"\baddress\b",
                "balance": r"\bbalance\b", "product": r"\bproduct\b",
                "price": r"\b(?:unit\s+price|price|rate)\b", "qty": r"\b(?:quantity|qty)\b"}
    matches = [(k, re.search(p, b.text, re.I)) for k, p in patterns.items()]
    matches = [(k, match) for k, match in matches if match]
    matches.sort(key=lambda item: item[1].start())
    multiple = re.search(r"\b(?:and|also)\s+(?:transport|advance|delivery|address|balance|product|price|rate|quantity|qty)\b", b.text, re.I)
    if matches and not multiple and (matches[0][0] not in NUM or len(matches) == 1):
        k, match = matches[0]
        raw = re.sub(r"^\s*(?::|to\b|is\b|should be\b)\s*", "", b.text[match.end():], flags=re.I).strip()
    elif not matches and re.fullmatch(rf"\s*make it\s+{NUMBER}\s*[.!]?", b.text, re.I):
        k, raw = "qty", b.text
    elif not matches and re.fullmatch(rf"\s*(?:rs\.?|₹|rupees?)\s*{NUMBER}\s*[.!]?", b.text, re.I):
        k, raw = "price", b.text
    else:
        raise HTTPException(422, "Name one field to change, for example transport 500 or price 400")
    with closing(db()) as c:
        authorize(c, oid, authorization)
        return apply(c, oid, k, raw, "Spoken correction")


def by_token(c, token):
    o = c.execute("select id, buyer from orders where buyer=? or seller=?", (token, token)).fetchone()
    if not o:
        raise HTTPException(404, "Link not found")
    return o["id"], "buyer" if o["buyer"] == token else "seller"


@app.get("/api/t/{token}")
def by_link(token: str):
    with closing(db()) as c:
        oid, role = by_token(c, token)
        return {**view(c, oid), "role": role}


@app.post("/api/t/{token}/approve")
def approve(token: str, b: Approval):
    with closing(db()) as c:
        # Serialize approval with edits so the version check and insert are atomic.
        c.execute("begin immediate")
        oid, role = by_token(c, token)
        v = view(c, oid)
        if b.version != v["version"]:
            raise HTTPException(409, "The order changed. Refresh and review the latest version before approving")
        if v["questions"]:
            raise HTTPException(409, "The order still has open questions")
        c.execute("insert or ignore into approvals values(?,?,?,?)", (oid, b.version, role, now()))
        out = view(c, oid)
        if out["status"] == "confirmed":
            c.execute("insert or ignore into receipts values(?,?,?,?)", (oid, b.version, canon(c, oid, b.version), now()))
        c.commit()
        return {**out, "role": role}


def canon(c, oid, n):
    v = c.execute("select * from versions where oid=? and n=?", (oid, n)).fetchone()
    a = {r["role"]: r["at"] for r in c.execute("select * from approvals where oid=? and n=?", (oid, n))}
    body = {"order_id": oid, "version": n, "terms": json.loads(v["fields"]), "evidence": json.loads(v["ev"]),
            "buyer_approved_at": a.get("buyer"), "seller_approved_at": a.get("seller")}
    return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


@app.get("/api/orders/{oid}/receipt")
def receipt(oid: str, authorization: str = Header(default="")):
    with closing(db()) as c:
        authorize(c, oid, authorization, owner_only=False)
        v = view(c, oid)
        r = c.execute("select * from receipts where oid=? and n=?", (oid, v["version"])).fetchone()
        matches = canon(c, oid, v["version"]) == r["digest"] if r else False
    note = ("A locally stored hash can show that this record no longer matches the digest made at confirmation. "
            "It cannot stop someone with database access from changing both. It is not tamper-proof, legally binding or identity verification.")
    if not r:
        return {"stored": False, "note": "No receipt yet: the current version is not confirmed by both parties. " + note}
    return {"stored": True, "digest": r["digest"], "created_at": r["at"], "matches": matches, "note": note}


@app.get("/api/benchmark")
def benchmark():
    import evaluate
    return evaluate.run()


FRONT = Path(os.getenv("FRONTEND_DIR", Path(__file__).resolve().parent.parent / "frontend"))
if FRONT.exists():
    app.mount("/", StaticFiles(directory=FRONT, html=True), name="ui")
