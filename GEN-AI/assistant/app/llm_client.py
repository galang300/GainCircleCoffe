import math
import os
import httpx

DEFAULT_TIMEOUT_SECONDS = 10.0
DEFAULT_TEMPERATURE = 0.2
DEFAULT_MAX_TOKENS = 1200


class LLMUnavailableError(Exception):
    pass


def _parse_timeout(raw: str | None, default: float = DEFAULT_TIMEOUT_SECONDS) -> float:
    if raw is None or not raw.strip():
        return default
    try:
        parsed = float(raw)
    except ValueError:
        return default
    if not math.isfinite(parsed) or parsed <= 0:
        return default
    return parsed


class OpenAICompatibleClient:
    def __init__(
        self,
        base_url: str | None = None,
        api_key: str | None = None,
        model: str | None = None,
        timeout_seconds: float | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.base_url = (
            base_url if base_url is not None else os.getenv("LLM_BASE_URL", "https://api.openai.com/v1")
        ).rstrip("/")
        self.api_key = api_key if api_key is not None else os.getenv("LLM_API_KEY", "")
        self.model = model if model is not None else os.getenv("LLM_MODEL", "gpt-4o-mini")
        if timeout_seconds is not None and math.isfinite(timeout_seconds) and timeout_seconds > 0:
            self.timeout_seconds = timeout_seconds
        else:
            self.timeout_seconds = _parse_timeout(os.getenv("LLM_TIMEOUT_SECONDS"))
        self._transport = transport

    async def generate(
        self,
        system_prompt: str,
        user_prompt: str,
        examples: list[tuple[str, str]] | None = None,
    ) -> str:
        """Panggil chat completion. `examples` = pasangan (pertanyaan, jawaban) few-shot."""
        if not self.api_key.strip():
            raise LLMUnavailableError("LLM_API_KEY belum dikonfigurasi.")

        url = f"{self.base_url}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": self.model,
            "temperature": DEFAULT_TEMPERATURE,
            "max_tokens": DEFAULT_MAX_TOKENS,
            "messages": [
                {"role": "system", "content": system_prompt},
                *(
                    message
                    for question, answer in (examples or [])
                    for message in (
                        {"role": "user", "content": question},
                        {"role": "assistant", "content": answer},
                    )
                ),
                {"role": "user", "content": user_prompt},
            ],
        }

        try:
            async with httpx.AsyncClient(
                timeout=self.timeout_seconds,
                transport=self._transport,
            ) as client:
                response = await client.post(url, headers=headers, json=payload)
        except httpx.TimeoutException as exc:
            raise LLMUnavailableError("Permintaan ke layanan LLM melebihi batas waktu.") from exc
        except httpx.HTTPError as exc:
            raise LLMUnavailableError("Gagal terhubung ke layanan LLM.") from exc

        if response.status_code != 200:
            raise LLMUnavailableError(f"Layanan LLM merespons status {response.status_code}.")

        try:
            body = response.json()
            content = body["choices"][0]["message"]["content"]
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise LLMUnavailableError("Format respons layanan LLM tidak valid.") from exc

        if not isinstance(content, str) or not content.strip():
            raise LLMUnavailableError("Layanan LLM mengembalikan jawaban kosong.")

        return content.strip()
