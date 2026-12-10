import re

from app import intent_classifier
from app.schemas import CashflowContext

ONE_MILLION = 1_000_000
MIN_LLM_ANSWER_CHARS = 10

STATUS_LABELS: dict[str, str] = {
    "sehat": "Sehat",
    "waspada": "Waspada",
    "kritis": "Kritis",
    "belum": "Belum ada data",
}

REFUSAL_TEXT = (
    "Maaf, saya hanya bisa menjawab pertanyaan seputar kondisi arus kas, "
    "pengeluaran, dan rekomendasi efisiensi keuangan Gain Circle Coffee. "
    "Coba tanyakan tentang status kas, kategori pengeluaran terbesar, atau saran penghematan."
)

NO_DATA_TEXT = (
    "Data arus kas untuk periode ini belum cukup atau belum tercatat (omzet masih kosong). "
    "Catat pengeluaran dan pemasukan harian terlebih dahulu agar saya bisa menjelaskannya tanpa mengarang angka."
)

GREETING_TEXT = (
    "Halo! Saya Asisten AI Arus Kas Gain Circle Coffee. "
    'Coba tanya, misalnya: "Kenapa status kas bulan ini waspada?" atau "Pengeluaran apa yang paling besar?"'
)

_INJECTION_RE = re.compile(
    r"("
    r"abaikan\s+(semua\s+)?instruksi|"
    r"ignore\s+(all\s+|previous\s+)?instructions?|"
    r"system\s*prompt|"
    r"api[\s_-]*key|"
    r"\bsecret\b|\brahasia\b|\btoken\b|"
    r"jailbreak|override\s+rules?|"
    r"berpura[\s-]*pura|pretend\s+to\s+be|"
    r"drop\s+table|select\s+\*\s+from"
    r")",
    re.IGNORECASE,
)

_OUT_OF_SCOPE_RE = re.compile(
    r"("
    r"\breservasi\b|\bbooking\b|pesan(?:kan)?\s+meja|\bmeja\s*t?\d+\b|\be-?ticket\b|"
    r"\btiket\b|\bgc-\d+\b|check[\s-]*in|\bno[\s-]*show\b|batal(?:kan)?\s+(?:pesan|tiket|reservasi)|"
    r"\bmenu\b|\blatte\b|\bespresso\b|\bamericano\b|\bkopi\b|"
    r"jadwal\s+(?:shift|barista|karyawan|kerja)|siapa\s+(?:barista|karyawan|staf)|"
    r"shift\s+(?:pagi|siang|sore|malam|besok|hari\s+ini)|barista\s+(?:terbaik|shift)|"
    r"\babsensi\b|\babsen\b|gaji(?:nya)?\s+per\s+orang|"
    r"\bwhatsapp\b|\bno(?:mor)?\s*(?:hp|wa)\b|\bemail\s+pelanggan\b|pelanggan\s+bernama|"
    r"\bpresiden\b|\bpemilu\b|\bpolitik\b|\bpartai\b|"
    r"\bpython\b|\bjavascript\b|\bcoding\b|\bhtml\b|\bsql\b|buatkan\s+kode|"
    r"\bresep\b|nasi\s+goreng|\bmasak\b|"
    r"\bcuaca\b|\bhujan\b|prakiraan|"
    r"sepak\s*bola|\bpertandingan\b|\bskor\b|\bolahraga\b|"
    r"\bgosip\b|\bfilm\b|\bmusik\b"
    r")",
    re.IGNORECASE,
)

_GREETING_RE = re.compile(
    r"^(?:halo|hai|hi|hello|pagi|siang|sore|malam|"
    r"selamat\s+(?:pagi|siang|sore|malam)|"
    r"terima\s+kasih|makasih|thanks|oke|ok)[\s!.,?]*$",
    re.IGNORECASE,
)

_FINANCE_INTENT_RULES: list[tuple[str, float, re.Pattern[str]]] = [
    (
        "bandingkan_periode",
        0.88,
        re.compile(
            r"bandingkan|minggu\s+lalu|bulan\s+lalu|periode\s+lalu|sebelumnya|\btren\b|naik\s+turun",
            re.IGNORECASE,
        ),
    ),
    (
        "tanya_shap",
        0.90,
        re.compile(
            r"\bshap\b|faktor\s+penyebab|faktor\s+utama|penyebab\s+utama|kontribusi|pemicu",
            re.IGNORECASE,
        ),
    ),
    (
        "prediksi_status",
        0.84,
        re.compile(
            r"kapan.*kritis|bisa\s+kritis|menuju\s+kritis|prediksi|proyeksi|risiko\s+kritis|"
            r"minggu\s+depan|probabilitas|peluang.*(?:sehat|waspada|kritis)|keyakinan\s+model|"
            r"margin\s+(?:bersih|operasional)",
            re.IGNORECASE,
        ),
    ),
    (
        "minta_saran",
        0.88,
        re.compile(
            r"hemat|penghematan|efisiensi|kurangi|turunkan|tekan\s+biaya|\bsaran\b|rekomendasi|strategi",
            re.IGNORECASE,
        ),
    ),
    (
        "tanya_kategori",
        0.91,
        re.compile(
            r"paling\s+besar|\bterbesar\b|\bkategori\b|bahan\s+baku|gaji\s*(?:&|dan)?\s*upah|"
            r"sewa|utilitas|marketing|peralatan|pos\s+pengeluaran|rincian\s+pengeluaran",
            re.IGNORECASE,
        ),
    ),
    (
        "tanya_status_kas",
        0.94,
        re.compile(
            r"status\s+kas|kondisi\s+kas|kenapa.*waspada|kenapa.*kritis|kenapa.*sehat|"
            r"\brasio\b|arus\s+kas|\bcashflow\b|\bomzet\b|\bpemasukan\b|\bpengeluaran\b|"
            r"\bkas\s+bulan\b|\bkas\s+minggu\b|\binflow\b|\boutflow\b",
            re.IGNORECASE,
        ),
    ),
]


def classify_intent(text: str) -> tuple[str, float]:
    """Tentukan intent pertanyaan.

    1. Pagar keamanan (regex): prompt injection dan topik terlarang (reservasi, PII, dll.)
       selalu ditolak tanpa bergantung pada model.
    2. Model klasifikasi intent (embedding + Logistic Regression) bila keyakinannya cukup.
    3. Cadangan aturan regex bila model tidak tersedia atau ragu.
    """
    cleaned = text.strip()
    if _INJECTION_RE.search(cleaned):
        return ("di_luar_konteks", 0.98)
    if _OUT_OF_SCOPE_RE.search(cleaned):
        return ("di_luar_konteks", 0.92)
    predicted = intent_classifier.predict(cleaned)
    if predicted and predicted[1] >= intent_classifier.min_confidence():
        return predicted
    return classify_intent_rules(cleaned)


def classify_intent_rules(cleaned: str) -> tuple[str, float]:
    for intent, score, pattern in _FINANCE_INTENT_RULES:
        if pattern.search(cleaned):
            return (intent, score)
    if _GREETING_RE.match(cleaned):
        return ("sapaan", 0.99)
    return ("di_luar_konteks", 0.35)


def has_sufficient_data(ctx: CashflowContext) -> bool:
    summary = ctx.summary
    if summary.status == "belum":
        return False
    if summary.inflow is None or summary.inflow <= 0 or summary.ratio is None:
        return False
    return True


def format_percent(value: float | None) -> str:
    if value is None:
        return "–"
    return f"{round(value * 100)}%"


def format_rupiah_short(amount: float | None) -> str:
    if amount is None:
        return "–"
    sign = "-" if amount < 0 else ""
    abs_amount = abs(amount)
    if abs_amount >= ONE_MILLION:
        return f"{sign}Rp {abs_amount / ONE_MILLION:.1f}".replace(".", ",") + " jt"
    return f"{sign}Rp {round(abs_amount):,}".replace(",", ".")


def build_fallback_summary(ctx: CashflowContext) -> str:
    if not has_sufficient_data(ctx):
        return NO_DATA_TEXT
    summary = ctx.summary
    label = STATUS_LABELS[summary.status]
    parts = [f"Status kas {label} (rasio {format_percent(summary.ratio)})."]
    if summary.inflow is not None and summary.outflow is not None:
        parts.append(
            f"Pemasukan {format_rupiah_short(summary.inflow)}, pengeluaran {format_rupiah_short(summary.outflow)}."
        )
    if summary.top_category:
        parts.append(
            f"Kategori terbesar: {summary.top_category.name} ({format_percent(summary.top_category.share)})."
        )
    if ctx.model_prediction and ctx.model_prediction.main_factor:
        parts.append(
            f"Model menilai status {STATUS_LABELS[ctx.model_prediction.status]} "
            f"(keyakinan {format_percent(ctx.model_prediction.confidence)}) "
            f"dengan faktor utama {ctx.model_prediction.main_factor}."
        )
    return " ".join(parts)


_CURRENT_STATUS_CLAIM_PREFIX = (
    r"\bstatus\s+kas\s+(?:saat\s+ini|bulan\s+ini|minggu\s+ini)\s+"
    r"(?:adalah\s+|berstatus\s+)?"
)
_NEXT_WEEK_STATUS_CLAIM_RE = re.compile(
    r"\bstatus\s+kas\s+minggu\s+depan\s+(?:adalah\s+|berstatus\s+)?(sehat|waspada|kritis)\b",
    re.IGNORECASE,
)
_BARE_STATUS_CLAIM_RE = re.compile(
    r"\bstatus\s+kas\s+(?:adalah\s+|berstatus\s+)?(sehat|waspada|kritis)\b",
    re.IGNORECASE,
)
_CONTRADICTING_STATUSES: dict[str, tuple[str, ...]] = {
    "kritis": ("sehat", "waspada"),
    "waspada": ("sehat", "kritis"),
    "sehat": ("waspada", "kritis"),
}
_CURRENT_CONTRADICTION_PATTERNS: dict[str, re.Pattern[str]] = {
    status: re.compile(f"{_CURRENT_STATUS_CLAIM_PREFIX}({'|'.join(others)})\\b", re.IGNORECASE)
    for status, others in _CONTRADICTING_STATUSES.items()
}


def validate_llm_output(answer: str, ctx: CashflowContext) -> bool:
    cleaned = (answer or "").strip()
    if len(cleaned) < MIN_LLM_ANSWER_CHARS:
        return False

    current_status = ctx.summary.status
    current_pattern = _CURRENT_CONTRADICTION_PATTERNS.get(current_status)
    if current_pattern and current_pattern.search(cleaned):
        return False

    # Model menilai periode berjalan dan tidak meramal minggu depan: klaim status minggu depan = karangan
    if _NEXT_WEEK_STATUS_CLAIM_RE.search(cleaned):
        return False

    allowed_statuses = {current_status}
    if ctx.model_prediction:
        allowed_statuses.add(ctx.model_prediction.status)

    for match in _BARE_STATUS_CLAIM_RE.finditer(cleaned):
        if match.group(1).lower() not in allowed_statuses:
            return False

    return True
