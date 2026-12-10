"""Model providers for the wazoobench task-agent loop.

The runner's agent loop is provider-neutral: it asks a provider for one model
turn, runs the bash calls that turn asks for, and hands the results back. Each
provider owns its own transcript, because the wire formats differ (DeepSeek's
OpenAI-compatible chat completions vs. Anthropic's Messages API).

- ``deepseek``: raw ``urllib`` against the OpenAI-compatible endpoint (the
  original ``deepseek_driver`` path, kept standard-library only).
- ``claude``: the official ``anthropic`` SDK (``pip install -r
  requirements.txt``). Credentials resolve the SDK's usual way:
  ``ANTHROPIC_API_KEY``, or an ``ant auth login`` profile.

Benchmark-integrity notes for ``claude``:

- No server-side refusal fallbacks. A fallback re-runs the turn on a different
  model, which would silently mix models inside one measured run. A refusal is
  recorded as ``stop_reason="refusal"`` instead.
- Thinking stays on (adaptive, the model default) and every assistant turn is
  sent back unchanged, thinking blocks included.
"""

from __future__ import annotations

import json
import urllib.request
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any

import deepseek_driver as driver


@dataclass
class ToolCall:
    id: str
    name: str
    arguments: dict


@dataclass
class ToolResult:
    call: ToolCall
    exit_code: int
    output: str


@dataclass
class Turn:
    """One model turn, normalized across providers."""

    text: str
    calls: list[ToolCall]
    usage: dict = field(default_factory=dict)  # input_tokens, cached_input_tokens, output_tokens
    stop: str = "end_turn"  # end_turn | tool_use | refusal | max_tokens | ...


def tool_result_text(result: ToolResult) -> str:
    return f"exit_code={result.exit_code}\n{result.output}"


class Provider(ABC):
    name: str
    default_model: str
    key_env: str
    key_required: bool = True

    def __init__(self, model: str | None = None, api_key: str | None = None, api_base: str | None = None):
        self.model = model or self.default_model
        self.api_key = api_key
        self.api_base = api_base
        self.transcript: list[dict] = []

    @abstractmethod
    def start(self, system: str, instruction: str) -> None:
        """Reset the transcript to the system prompt and the task instruction."""

    @abstractmethod
    def step(self) -> Turn:
        """Ask the model for one turn and append it to the transcript."""

    @abstractmethod
    def add_tool_results(self, results: list[ToolResult]) -> None:
        """Append the bash results for the last turn's calls."""

    def preflight(self) -> tuple[bool, str]:
        """Check before any paid call that the account can afford a run."""
        return True, "no pre-flight for this provider"


class DeepSeekProvider(Provider):
    name = "deepseek"
    default_model = "deepseek-v4-flash"
    key_env = "DEEPSEEK_API_KEY"
    min_balance_usd = 1.00
    # DeepSeek accounts report balances in the currency they were topped up in.
    # The hard floor is USD; for CNY accounts we keep a conservative conversion
    # so the "$1.00" floor still protects the account (documented approximation,
    # not a market quote).
    cny_per_usd_floor = 7.0

    def __init__(self, model: str | None = None, api_key: str | None = None, api_base: str | None = None):
        super().__init__(model, api_key, api_base or driver.DEFAULT_API_BASE)
        self.system = ""

    def start(self, system: str, instruction: str) -> None:
        self.system = system
        self.transcript = [{"role": "system", "content": system}, {"role": "user", "content": instruction}]

    def step(self) -> Turn:
        payload = {"model": self.model, "messages": self.transcript, "tools": driver.TOOLS}
        response = driver.chat(self.api_base, self.api_key, self.model, payload)
        counts = response.get("usage") or {}
        usage = {
            "input_tokens": int(counts.get("prompt_tokens") or 0),
            "cached_input_tokens": int((counts.get("prompt_tokens_details") or {}).get("cached_tokens") or 0),
            "output_tokens": int(counts.get("completion_tokens") or 0),
        }
        choice = (response.get("choices") or [{}])[0]
        message = choice.get("message") or {}
        calls = [ToolCall(c["id"], c["name"], c["arguments"]) for c in driver.assistant_tool_calls(message)]
        text = message.get("content") or ""
        if calls:
            self.transcript.append({
                "role": "assistant",
                "content": text,
                "tool_calls": [
                    {"id": c.id, "type": "function",
                     "function": {"name": c.name, "arguments": json.dumps(c.arguments)}}
                    for c in calls
                ],
            })
        return Turn(text=text, calls=calls, usage=usage, stop="tool_use" if calls else "end_turn")

    def add_tool_results(self, results: list[ToolResult]) -> None:
        for result in results:
            self.transcript.append({"role": "tool", "tool_call_id": result.call.id, "content": tool_result_text(result)})

    def preflight(self) -> tuple[bool, str]:
        remaining, detail = self.balance_remaining_usd()
        if remaining is None or remaining < self.min_balance_usd:
            return False, f"balance below the ${self.min_balance_usd:.2f} floor ({detail})"
        return True, detail

    def balance_remaining_usd(self) -> tuple[float | None, str]:
        """GET /user/balance; returns (remaining in USD-equivalent, detail)."""
        request = urllib.request.Request(
            f"{self.api_base.rstrip('/')}/user/balance",
            headers={"Authorization": f"Bearer {self.api_key}"},
        )
        with urllib.request.urlopen(request, timeout=60) as response:
            data = json.loads(response.read().decode())
        infos = data.get("balance_infos") or []
        detail = json.dumps(data)
        if not infos:
            return None, detail
        total = sum(float(info.get("total_balance") or 0) for info in infos)
        currencies = {info.get("currency", "?") for info in infos}
        if currencies == {"CNY"}:
            return total / self.cny_per_usd_floor, f"remaining CNY {total} (>= / {self.cny_per_usd_floor})"
        if currencies == {"USD"} or len(currencies) == 1:
            return total, f"remaining {total} {next(iter(currencies))}"
        return None, detail


CLAUDE_TOOLS = [{
    "name": "bash",
    "description": "Run a shell command inside the task container. Returns the exit code, then stdout and stderr.",
    "input_schema": {
        "type": "object",
        "properties": {"command": {"type": "string", "description": "The shell command to run."}},
        "required": ["command"],
        "additionalProperties": False,
    },
    "strict": True,
}]


def _block_dict(block: Any) -> dict:
    if isinstance(block, dict):
        return block
    return block.model_dump(mode="json", exclude_none=True)


class ClaudeProvider(Provider):
    name = "claude"
    # Opus 5.5 is one of the models the benchmark accepts for official task runs.
    default_model = "claude-opus-5-5"
    key_env = "ANTHROPIC_API_KEY"
    key_required = False  # the SDK also reads an `ant auth login` profile
    max_tokens = 16_000

    def __init__(self, model: str | None = None, api_key: str | None = None, api_base: str | None = None,
                 effort: str = "high", client: Any = None):
        super().__init__(model, api_key, api_base)
        self.effort = effort
        self.system = ""
        if client is None:
            import anthropic  # deferred: the deepseek path stays standard-library only

            kwargs: dict = {}
            if api_key:
                kwargs["api_key"] = api_key
            if api_base:
                kwargs["base_url"] = api_base
            client = anthropic.Anthropic(**kwargs)
        self.client = client

    def start(self, system: str, instruction: str) -> None:
        self.system = system
        self.transcript = [{"role": "user", "content": instruction}]

    def step(self) -> Turn:
        response = self.client.messages.create(
            model=self.model,
            max_tokens=self.max_tokens,
            system=self.system,
            tools=CLAUDE_TOOLS,
            messages=self.transcript,
            output_config={"effort": self.effort},
            cache_control={"type": "ephemeral"},
        )
        counts = response.usage
        cache_read = int(getattr(counts, "cache_read_input_tokens", 0) or 0)
        cache_write = int(getattr(counts, "cache_creation_input_tokens", 0) or 0)
        usage = {
            "input_tokens": int(counts.input_tokens or 0) + cache_read + cache_write,
            "cached_input_tokens": cache_read,
            "output_tokens": int(counts.output_tokens or 0),
        }
        blocks = [_block_dict(b) for b in response.content]
        self.transcript.append({"role": "assistant", "content": blocks})
        text = "\n".join(b.get("text", "") for b in blocks if b.get("type") == "text")
        stop = response.stop_reason or "end_turn"
        calls = []
        if stop == "tool_use":
            calls = [ToolCall(b["id"], b["name"], dict(b.get("input") or {})) for b in blocks if b.get("type") == "tool_use"]
        return Turn(text=text, calls=calls, usage=usage, stop=stop)

    def add_tool_results(self, results: list[ToolResult]) -> None:
        if not results:
            return
        self.transcript.append({
            "role": "user",
            "content": [
                {"type": "tool_result", "tool_use_id": r.call.id, "content": tool_result_text(r),
                 "is_error": r.exit_code != 0}
                for r in results
            ],
        })


PROVIDERS: dict[str, type[Provider]] = {p.name: p for p in (DeepSeekProvider, ClaudeProvider)}


def make_provider(name: str, model: str | None = None, api_key: str | None = None, api_base: str | None = None,
                  **options: Any) -> Provider:
    try:
        cls = PROVIDERS[name]
    except KeyError:
        raise ValueError(f"unknown provider {name!r}; choose one of {sorted(PROVIDERS)}") from None
    return cls(model=model, api_key=api_key, api_base=api_base, **options)
