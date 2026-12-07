"""
MSE-д өгсөн санхүүгийн тайлангийн PDF-ийг задлах (pure функцууд + pypdf-ээр текст гаргах).

Компанийн төрлөөс (үйлдвэр/худалдаа, даатгал, ББСБ, банк) болон оноос хамаарч мөрийн код
өөр өөр байдаг тул **нийт дүнгийн мөрийн нэрээр** (label) таньж авна. Тайлангийн үндсэн
хүснэгтүүд тэмдэглэлээс өмнө байдаг тул нэр бүрийн **эхний** таарсан мөрийг авна.
Мөр бүрийн хамгийн сүүлийн тоо = тайлант үеийн (эцсийн) дүн.
Нэгж: "/Мянган төгрөг/", "in MNT thousands" гэх мэт толгойгоос.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

CODE_RE = re.compile(r"^(?:№|\d+|b)(?:\.\d+)*\.?$")
NUM_RE = re.compile(r"^\(?-?[\d,]+(?:\.\d+)?\)?$")
DASH = {"-", "—", "–"}

# (талбар, таарах regex-ууд, хасах regex-ууд). Нэрийг жижиг үсэг, нэг хоосон зайтай болгож харьцуулна.
RULES: list[tuple[str, list[str], list[str]]] = [
    ("totalAssets", [r"нийт хөрөнгийн дүн", r"^нийт актив", r"активын нийт дүн", r"^total assets",
                     r"^нийт хөрөнгө$", r"^хөрөнгийн нийт дүн"], []),
    ("totalLiabilities", [r"өр төлбөрийн нийт дүн", r"нийт өр төлбөрийн дүн", r"^нийт өр төлбөр$",
                          r"^total liabilities"], [r"өмч"]),
    ("totalEquity", [r"^эздийн өмчийн дүн", r"^эзэмшигчдийн өмчийн дүн", r"^өөрийн хөрөнгийн дүн",
                     r"^нийт өөрийн хөрөнгө", r"^total equity$", r"^эздийн өмчийн нийт дүн",
                     r"^нийт эзэмшигчдийн өмч", r"^нийт эздийн өмч", r"^нийт өмч$",
                     r"^эзэмшигчдийн өмчийн нийт дүн"],
     [r"өр төлбөр", r"liabilities", r"ногдох"]),
    ("netIncome", [r"тайлант үеийн цэвэр ашиг", r"^цэвэр ашиг", r"^net profit", r"тайлант хугацааны цэвэр ашиг",
                   r"^тайлант жилийн (цэвэр )?(ашиг|алдагдал)", r"^тайлант үеийн (ашиг|алдагдал)",
                   r"^жилийн (цэвэр )?(ашиг|алдагдал)"],
     [r"ногдох", r"хувьцаа", r"зогсоосон", r"бусад", r"дэлгэрэнгүй"]),
    ("sales", [r"^борлуулалтын орлого", r"^нийт борлуулалтын орлого"], [r"өртөг"]),
    ("premiums", [r"даатгалын хураамжийн нийт орлого", r"даатгалын хураамжийн орлого"], [r"цэвэр"]),
    ("interestIncome", [r"^хүүгийн орлого", r"^хүүний орлого$", r"^interest income",
                        r"^үр ашигт хүүгийн аргыг ашиглан тооцоолсон хүүгийн"], []),
    ("otherIncome", [r"^хүүгийн бус орлого", r"^бусад орлого", r"^other income"], []),
    ("shortLoans", [r"^богино хугацаат зээл"], [r"хүү"]),
    ("longLoans", [r"^урт хугацаат +зээл"], [r"хүү"]),
]


# Орлогын мөр сөрөг байх боломжгүй: сөрөг бол мөнгөн гүйлгээний тохируулгын мөр (жишээ нь
# "Хүүгийн орлого болон түүнтэй адилтгах орлого (1,178,768,938)") тул алгасаж хайлтыг үргэлжлүүлнэ.
POSITIVE_ONLY = {"sales", "premiums", "interestIncome"}


def _nospace(pattern: str) -> str:
    return pattern.replace(" +", "").replace(" ", "")


@dataclass
class Parsed:
    unit: int = 1
    period: str | None = None
    raw: dict[str, float | None] = field(default_factory=dict)
    kind: str | None = None
    ncols: dict[str, int] = field(default_factory=dict)  # мөрөнд уншигдсан тооны багана  # sales | insurance | finance


def parse_num(tok: str) -> float | None:
    t = tok.strip()
    if t in DASH:
        return None
    neg = t.startswith("(") and t.endswith(")")
    t = t.strip("()").replace(",", "")
    try:
        v = float(t)
    except ValueError:
        return None
    return -v if neg else v


def is_value(tok: str) -> bool:
    t = tok.strip()
    return t in DASH or bool(NUM_RE.match(t))


def detect_unit(text: str) -> int:
    low = text.lower()
    if "сая төгрөг" in low or "in mnt millions" in low or "in millions" in low:
        return 1_000_000
    if "мянган төгрөг" in low or "мян.төг" in low or "thousand" in low:
        return 1_000
    return 1


# OCR-ын тогтмол андуурал (т → г): "Нийгхөрөнгийн", "Ургхугацаат"
OCR_FIXES = [(r"\bнийг(?=\s*(?:хөр|өр|эзд|эзэм|ашиг|актив))", "нийт"), (r"\bург(?=\s*хуга)", "урт")]


def norm_label(s: str) -> str:
    s = s.lower().replace("(", " (").replace(")", ") ")
    s = re.sub(r"[\s ]+", " ", s).strip()
    s = re.sub(r"^[^\w(]+|[^\w)]+$", "", s)  # эхний/сүүлийн хашилт, цэг
    for pat, rep in OCR_FIXES:
        s = re.sub(pat, rep, s)
    return re.sub(r"\( ", "(", re.sub(r" \)", ")", s))


def split_line(line: str) -> tuple[str | None, list[str]]:
    """(шошго, утгууд). Баганууд 3+ хоосон зайгаар тусгаарлагдсан."""
    # pypdf заримдаа "144,344,329"-ийг "144,      344,329" гэж таслана → нийлүүлнэ
    line = re.sub(r"(\d,)\s+(?=\d{3}\b)", r"\1", line)
    parts = [p.strip() for p in re.split(r"\s{3,}", line.strip()) if re.search(r"\w", p)]
    if parts and CODE_RE.match(parts[0]):
        parts = parts[1:]
    values: list[str] = []
    while parts and (is_value(parts[-1]) or (values and _junk(parts[-1]))):
        p = parts.pop()
        if is_value(p):
            values.insert(0, p)
    while parts and _junk(parts[-1]):
        parts.pop()  # OCR-ын хог ("a", "ий:") нэр ба тооны хооронд
    return (" ".join(parts) if parts else None), values


def _junk(part: str) -> bool:
    """1–3 тэмдэгттэй, цифргүй хэсэг (OCR хог). Мөрийн код биш."""
    return len(part) <= 3 and not re.search(r"\d", part)


DATE_COL_RE = re.compile(r"^(\d{4})(?:[.\-/](\d{2})[.\-/](\d{2}))?$")


def current_first(lines: list[str]) -> bool:
    """Тайлант үе эхний баганад уу. MSE-ийн загварт (Эхний/Эцсийн үлдэгдэл) тайлант үе сүүлд байдаг ч аудитын
    тайланд "2023.06.30   2022.12.31" эсвэл "2022   2021" гэж эхэнд нь байдаг (GOV). Эхний ийм толгойгоор шийднэ."""
    for line in lines:
        parts = [x.strip() for x in re.split(r"\s{3,}", line.strip()) if x.strip()]
        dates = [m.groups() for x in parts if (m := DATE_COL_RE.match(x))]
        if len(dates) == 2 and len(parts) - 2 <= 1 and not any(DATE_COL_RE.match(x) is None and re.search(r"\d", x) for x in parts):
            a, b = ("".join(g or "" for g in d) for d in dates)
            if a[:4] != b[:4] or (len(a) == len(b) == 8 and a != b):
                return a > b
    return False


def parse_lines(lines: list[str]) -> Parsed:
    out = Parsed()
    first = current_first(lines)
    text = "\n".join(lines)
    out.unit = detect_unit("\n".join(lines[:400]))
    m = re.search(r"Тайлант үе:\s*(\d{4}\.\d{2}\.\d{2})\s*-\s*(\d{4}\.\d{2}\.\d{2})", text)
    if m:
        out.period = f"{m[1]}-{m[2]}"
    pending_label: str | None = None
    for line in lines:
        label, values = split_line(line)
        if label and not values:
            pending_label = label  # нэр дараагийн мөрөнд үргэлжилж, тоо тэнд байж болно
            continue
        if not label and values and pending_label:
            label = pending_label
        pending_label = None
        if not label or not values:
            continue
        nl = norm_label(label)
        ns = nl.replace(" ", "")  # OCR зай гээдэг: "НИЙТХӨРӨНГИЙН ДҮН"
        for key, pats, excl in RULES:
            if key in out.raw:
                continue
            hit = any(re.search(p, nl) or re.search(_nospace(p), ns) for p in pats)
            if hit and not any(re.search(x, nl) or re.search(_nospace(x), ns) for x in excl):
                # 2 үе (+тодруулгын дугаар) бол тайлант үе = сүүлээсээ 2 дахь. 4+ баганатай (сегментийн
                # хүснэгт гэх мэт) мөрөнд нийт дүн сүүлд байдаг тул хэвээр
                v = parse_num(values[-2] if first and len(values) in (2, 3) else values[-1])
                if key in POSITIVE_ONLY and (v is None or v <= 0):
                    break
                out.raw[key] = v * out.unit if v is not None else None
                out.ncols[key] = len(values)
                break
    r = out.raw
    out.kind = "sales" if "sales" in r else "insurance" if "premiums" in r else "finance" if "interestIncome" in r else None
    return out


YEAR_PATTERNS = [
    (r"(?:year|period) ended 31 december (\d{4})", 4),
    (r"as (?:at|of) 31 december (\d{4})", 4),
    (r"(\d{4}) оны 12 (?:дугаар|-р|-p) сарын 31", 4),
    (r"(?:period|six months) ended 30 june (\d{4})", 2),
    (r"as (?:at|of) 30 june (\d{4})", 2),
    (r"(\d{4}) оны 6 (?:дугаар|-р|-p) сарын 30", 2),
    (r"тайлант үе:\s*\d{4}\.\d{2}\.\d{2}\s*-\s*(\d{4})\.(12|06)\.\d{2}", 0),
]


def report_year(lines: list[str]) -> int | None:
    """Тайлангийн эхний хуудсуудаас тайлант оныг (хамгийн олон дурдагдсан) олно."""
    low = "\n".join(lines[:600]).lower()
    counts: dict[int, int] = {}
    for pat, _ in YEAR_PATTERNS:
        for m in re.finditer(pat, low):
            y = int(m.group(1))
            counts[y] = counts.get(y, 0) + 1
    if not counts:
        return None
    best = max(counts.values())
    return max(y for y, c in counts.items() if c == best)  # тэнцвэл сүүлийн он (харьцуулах багана өмнөх он)


def _sum(*vals: float | None) -> float | None:
    known = [v for v in vals if v is not None]
    return sum(known) if known else None


def to_fields(p: Parsed) -> dict[str, float | None]:
    r = p.raw
    if p.kind == "sales":
        revenue = r.get("sales")
    elif p.kind == "insurance":
        revenue = r.get("premiums")
    elif p.kind == "finance":
        revenue = _sum(r.get("interestIncome"), r.get("otherIncome"))
    else:
        revenue = None
    assets = r.get("totalAssets")
    if p.kind == "finance" and revenue is not None and assets and revenue < assets * 0.005:
        revenue = None  # банк/ББСБ-ийн орлого хөрөнгийн 0.5%-иас бага → тэмдэглэлийн хүснэгтээс андуурсан
    debt = None
    if p.kind == "sales" and ("shortLoans" in r or "longLoans" in r):
        debt = _sum(r.get("shortLoans"), r.get("longLoans")) or 0.0
    equity = r.get("totalEquity")
    if equity is None and r.get("totalAssets") is not None and r.get("totalLiabilities") is not None:
        equity = r["totalAssets"] - r["totalLiabilities"]  # өмчийн мөр олдоогүй (сөрөг өмчтэй үед түгээмэл)
    return {"revenue": revenue, "netIncome": r.get("netIncome"), "totalAssets": r.get("totalAssets"),
            "totalEquity": equity, "totalDebt": debt,
            "totalLiabilities": r.get("totalLiabilities")}


def check(fields: dict[str, float | None]) -> list[str]:
    """Баланс тэнцэх эсэх (хөрөнгө ≈ өр + өмч), гол талбар бүрэн эсэх."""
    a, l, e = fields.get("totalAssets"), fields.get("totalLiabilities"), fields.get("totalEquity")
    problems = []
    if a is None or e is None:
        problems.append("нийт хөрөнгө эсвэл өмч олдсонгүй")
    elif l is not None and a > 0 and abs(a - (l + e)) / a > 0.01:
        problems.append(f"баланс тэнцэхгүй: хөрөнгө {a:,.0f} ≠ өр {l:,.0f} + өмч {e:,.0f}")
    if fields.get("netIncome") is None:
        problems.append("цэвэр ашиг олдсонгүй")
    return problems


def extract_lines(path: str) -> list[str]:
    import logging

    from pypdf import PdfReader  # зөвхөн PDF уншихад хэрэгтэй

    logging.getLogger("pypdf").setLevel(logging.ERROR)
    lines: list[str] = []
    for page in PdfReader(path).pages:
        try:
            txt = page.extract_text(extraction_mode="layout") or ""
        except Exception:  # эвдэрсэн хуудас
            txt = ""
        lines += [l for l in txt.split("\n") if l.strip()]
    return lines
