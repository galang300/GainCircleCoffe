from datetime import datetime, timedelta, timezone
from app.guardrails import (
    GREETING_TEXT,
    NO_DATA_TEXT,
    REFUSAL_TEXT,
    STATUS_LABELS,
    build_fallback_summary,
    classify_intent,
    has_sufficient_data,
    validate_llm_output,
)
from app.llm_client import LLMUnavailableError, OpenAICompatibleClient
from app.retriever import retrieve
from app.schemas import AssistantData, AssistantRequest, CashflowContext

_WIB = timezone(timedelta(hours=7))


class AIUnavailableError(Exception):
    def __init__(self, fallback: str, detail: str = "") -> None:
        super().__init__(detail or "Asisten AI tidak tersedia.")
        self.fallback = fallback
        self.detail = detail


def now_wib_iso() -> str:
    return datetime.now(_WIB).isoformat(timespec="seconds")


def format_rupiah_short(amount: float | None) -> str:
    if amount is None:
        return "–"
    sign = "-" if amount < 0 else ""
    abs_val = abs(amount)
    if abs_val >= 1_000_000:
        return f"{sign}Rp {abs_val / 1_000_000:.1f}".replace(".", ",") + " jt"
    return f"{sign}Rp {round(abs_val):,}".replace(",", ".")


def build_prompts(question: str, ctx: CashflowContext, chunks: list[dict]) -> tuple[str, str]:
    s = ctx.summary
    status_label = STATUS_LABELS[s.status]
    ratio_pct = f"{round((s.ratio or 0) * 100)}%" if s.ratio is not None else "–"
    conf_pct = f"{round(s.confidence * 100)}%" if s.confidence is not None else "–"
    net_val = (s.inflow - s.outflow) if (s.inflow is not None and s.outflow is not None) else None

    system_prompt = (
        "Kamu adalah Asisten AI Arus Kas untuk pemilik Gain Circle Coffee (street coffee di Surabaya).\n"
        "Aturan wajib:\n"
        "1. Jawab dalam Bahasa Indonesia yang ringkas (maksimal 2-3 paragraf pendek atau poin bernomor), jelas, dan profesional.\n"
        "2. Tulis sebagai teks biasa tanpa format Markdown (jangan gunakan #, **, __, atau backtick).\n"
        "3. HANYA gunakan angka, status, kategori, dan faktor SHAP dari DATA KAS TERCATAT.\n"
        "4. Dilarang mengarang angka baru, mengubah status kas, atau menjawab topik di luar keuangan kafe.\n"
        "5. Jika data perbandingan atau detail tertentu tidak tersedia di konteks, nyatakan apa adanya."
    )

    lines = [
        "DATA KAS TERCATAT:",
        f"- Periode: {s.period_label}",
        f"- Status kas: {status_label}",
        f"- Rasio pengeluaran/omzet: {ratio_pct} (keyakinan model: {conf_pct})",
        f"- Pemasukan (inflow): {format_rupiah_short(s.inflow)}",
        f"- Pengeluaran (outflow): {format_rupiah_short(s.outflow)}",
        f"- Selisih bersih: {format_rupiah_short(net_val)}",
    ]
    if s.top_category:
        lines.append(
            f"- Kategori terbesar: {s.top_category.name} ({round(s.top_category.share * 100)}%)"
        )
    if s.main_factor:
        lines.append(f"- Faktor utama: {s.main_factor}")

    if ctx.categories:
        lines.append("- Rincian kategori pengeluaran:")
        for c in ctx.categories:
            lines.append(f"  * {c.category}: {format_rupiah_short(c.total)}")

    if ctx.shap:
        lines.append("- Kontribusi faktor SHAP:")
        for item in ctx.shap:
            lines.append(f"  * {item.label}: {item.value:+.2f}")

    if ctx.series:
        lines.append("- Tren periode terakhir:")
        for pt in ctx.series[-4:]:
            lines.append(
                f"  * {pt.label}: inflow {format_rupiah_short(pt.inflow)}, outflow {format_rupiah_short(pt.outflow)}"
            )

    if chunks:
        lines.append("\nREFERENSI GLOSARIUM (RAG):")
        for ch in chunks:
            lines.append(f"- [{ch['title']}] {ch['content']}")

    lines.append(f"\nPERTANYAAN PEMILIK:\n{question}")
    return system_prompt, "\n".join(lines)


async def answer_question(req: AssistantRequest, llm_client: OpenAICompatibleClient) -> AssistantData:
    intent, score = classify_intent(req.text)
    ts = now_wib_iso()

    if intent == "sapaan":
        return AssistantData(
            text=GREETING_TEXT,
            intent=intent,
            intent_score=score,
            sources=[],
            created_at=ts,
        )

    if intent == "di_luar_konteks":
        return AssistantData(
            text=REFUSAL_TEXT,
            intent=intent,
            intent_score=score,
            sources=[],
            created_at=ts,
        )

    if not has_sufficient_data(req.context):
        return AssistantData(
            text=NO_DATA_TEXT,
            intent=intent,
            intent_score=score,
            sources=["Data kas (belum tersedia)"],
            created_at=ts,
        )

    chunks = retrieve(req.text, intent, top_k=2)
    sources = [f"Data kas {req.context.summary.period_label}"] + [c["title"] for c in chunks]
    system_prompt, user_prompt = build_prompts(req.text, req.context, chunks)

    try:
        raw_answer = await llm_client.generate(system_prompt, user_prompt)
    except LLMUnavailableError as exc:
        raise AIUnavailableError(fallback=build_fallback_summary(req.context), detail=str(exc)) from exc

    if not validate_llm_output(raw_answer, req.context):
        raise AIUnavailableError(
            fallback=build_fallback_summary(req.context),
            detail="Output LLM tidak konsisten dengan status kas aktual.",
        )

    return AssistantData(
        text=raw_answer.strip(),
        intent=intent,
        intent_score=score,
        sources=sources,
        created_at=ts,
    )
