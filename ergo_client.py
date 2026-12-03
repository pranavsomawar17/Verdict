"""Reusable backend AI client for Amazon Ergo 1.0 via Experiential Labs."""

import os
from typing import Any, Generator, Iterable, Mapping

from dotenv import load_dotenv
from openai import APIConnectionError, APIError, AuthenticationError, OpenAI, RateLimitError

DEFAULT_BASE_URL = "https://api.experientiallabs.ai/v1"
DEFAULT_MODEL = "ergo-1.0"


class ErgoClientError(RuntimeError):
    """Raised when the Experiential Labs / Ergo 1.0 client encounters an error."""


def create_ergo_client(
    api_key: str | None = None,
    base_url: str | None = None,
) -> OpenAI:
    """Create an OpenAI-compatible client configured for Experiential Labs."""
    load_dotenv()
    resolved_key = api_key or os.getenv("EXPLABS_API_KEY")
    if not resolved_key:
        raise ErgoClientError(
            "EXPLABS_API_KEY is not set. Add it to your .env file or environment."
        )

    resolved_base_url = base_url or os.getenv("EXPLABS_BASE_URL", DEFAULT_BASE_URL)
    return OpenAI(api_key=resolved_key, base_url=resolved_base_url)


def chat_completion(
    messages: Iterable[Mapping[str, Any]],
    *,
    model: str = DEFAULT_MODEL,
    max_tokens: int | None = None,
    client: OpenAI | None = None,
    **kwargs: Any,
) -> Any:
    """Send a non-streaming chat completion request to Amazon Ergo 1.0."""
    active_client = client or create_ergo_client()
    params: dict[str, Any] = {
        "model": model,
        "messages": list(messages),
        **kwargs,
    }
    if max_tokens is not None:
        params["max_tokens"] = max_tokens

    try:
        return active_client.chat.completions.create(**params)
    except AuthenticationError as exc:
        raise ErgoClientError("Authentication failed. Check EXPLABS_API_KEY.") from exc
    except RateLimitError as exc:
        raise ErgoClientError("Rate limit exceeded on Experiential Labs API.") from exc
    except APIConnectionError as exc:
        raise ErgoClientError("Failed to connect to Experiential Labs API.") from exc
    except APIError as exc:
        raise ErgoClientError(f"Experiential Labs API error: {exc}") from exc


def stream_chat_completion(
    messages: Iterable[Mapping[str, Any]],
    *,
    model: str = DEFAULT_MODEL,
    max_tokens: int | None = None,
    client: OpenAI | None = None,
    **kwargs: Any,
) -> Generator[str, None, None]:
    """Stream text deltas from Amazon Ergo 1.0."""
    active_client = client or create_ergo_client()
    params: dict[str, Any] = {
        "model": model,
        "messages": list(messages),
        "stream": True,
        **kwargs,
    }
    if max_tokens is not None:
        params["max_tokens"] = max_tokens

    try:
        stream = active_client.chat.completions.create(**params)
        for chunk in stream:
            if chunk.choices and chunk.choices[0].delta.content:
                yield chunk.choices[0].delta.content
    except AuthenticationError as exc:
        raise ErgoClientError("Authentication failed. Check EXPLABS_API_KEY.") from exc
    except RateLimitError as exc:
        raise ErgoClientError("Rate limit exceeded on Experiential Labs API.") from exc
    except APIConnectionError as exc:
        raise ErgoClientError("Failed to connect to Experiential Labs API.") from exc
    except APIError as exc:
        raise ErgoClientError(f"Experiential Labs API error: {exc}") from exc
