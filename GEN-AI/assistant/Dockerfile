# Asisten AI Arus Kas (FastAPI + model intent + RAG FAISS + LLM)
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PORT=8001 \
    FASTEMBED_CACHE_PATH=/app/.cache/fastembed
WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
COPY knowledge ./knowledge
COPY models ./models

# Unduh model embedding & bangun indeks FAISS saat build, bukan saat server menyala
RUN python -c "from app.vector_store import build_index; build_index()" \
    && python -c "from app import intent_classifier; print(intent_classifier.predict('status kas bulan ini'))"

RUN useradd --create-home appuser && chown -R appuser /app
USER appuser

EXPOSE 8001
HEALTHCHECK --interval=30s --timeout=5s CMD python -c "import urllib.request,os;urllib.request.urlopen(f'http://127.0.0.1:{os.environ[\"PORT\"]}/health')"
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]
