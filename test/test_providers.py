"""Offline tests for the provider layer and the runner's agent loop.

No network: DeepSeek's ``driver.chat`` is patched and Claude gets a fake
client. Run with ``python3 -m unittest discover -s test -p "test_*.py"``.
"""

from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

import deepseek_driver as driver  # noqa: E402
import eval as wb_eval  # noqa: E402
import runner  # noqa: E402
from providers import ClaudeProvider, DeepSeekProvider, ToolCall, ToolResult, make_provider  # noqa: E402

MARKER = driver.DEFAULT_COMPLETION_MARKER


def deepseek_reply(content="", calls=(), prompt=10, completion=5, cached=0):
    message = {"content": content}
    if calls:
        message["tool_calls"] = [
            {"id": cid, "type": "function", "function": {"name": "bash", "arguments": f'{{"command": "{cmd}"}}'}}
            for cid, cmd in calls
        ]
    return {
        "choices": [{"message": message}],
        "usage": {"prompt_tokens": prompt, "completion_tokens": completion,
                  "prompt_tokens_details": {"cached_tokens": cached}},
    }


class FakeBlock:
    def __init__(self, **fields):
        self.fields = fields

    def model_dump(self, mode="json", exclude_none=True):
        return dict(self.fields)


class FakeClaudeClient:
    def __init__(self, replies):
        self.replies = list(replies)
        self.requests = []
        self.messages = SimpleNamespace(create=self._create)

    def _create(self, **kwargs):
        # snapshot: the provider appends to the same list after the call
        self.requests.append({**kwargs, "messages": [dict(m) for m in kwargs["messages"]]})
        return self.replies.pop(0)


def claude_reply(blocks, stop="tool_use", inp=10, out=5, cache_read=0, cache_write=0):
    return SimpleNamespace(
        content=[FakeBlock(**b) for b in blocks],
        stop_reason=stop,
        usage=SimpleNamespace(input_tokens=inp, output_tokens=out,
                              cache_read_input_tokens=cache_read, cache_creation_input_tokens=cache_write),
    )


class DeepSeekProviderTest(unittest.TestCase):
    def test_turn_and_transcript_keep_the_openai_shape(self):
        provider = DeepSeekProvider(api_key="test")
        provider.start("sys", "do it")
        with mock.patch.object(driver, "chat", return_value=deepseek_reply("", [("c1", "ls")], cached=4)):
            turn = provider.step()
        self.assertEqual([c.arguments for c in turn.calls], [{"command": "ls"}])
        self.assertEqual(turn.usage, {"input_tokens": 10, "cached_input_tokens": 4, "output_tokens": 5})
        provider.add_tool_results([ToolResult(turn.calls[0], 0, "a.txt")])
        self.assertEqual([m["role"] for m in provider.transcript], ["system", "user", "assistant", "tool"])
        self.assertEqual(provider.transcript[-1], {"role": "tool", "tool_call_id": "c1", "content": "exit_code=0\na.txt"})

    def test_preflight_floor(self):
        provider = DeepSeekProvider(api_key="test")
        with mock.patch.object(provider, "balance_remaining_usd", return_value=(0.5, "remaining 0.5 USD")):
            self.assertFalse(provider.preflight()[0])
        with mock.patch.object(provider, "balance_remaining_usd", return_value=(5.0, "remaining 5.0 USD")):
            self.assertTrue(provider.preflight()[0])


class ClaudeProviderTest(unittest.TestCase):
    def test_request_shape_and_tool_round_trip(self):
        client = FakeClaudeClient([
            claude_reply([
                {"type": "thinking", "thinking": "", "signature": "sig"},
                {"type": "tool_use", "id": "tu1", "name": "bash", "input": {"command": "ls"}},
            ], inp=3, cache_read=100, cache_write=7),
            claude_reply([{"type": "text", "text": "done"}], stop="end_turn"),
        ])
        provider = ClaudeProvider(client=client, effort="medium")
        provider.start("sys", "do it")
        turn = provider.step()
        self.assertEqual(turn.calls, [ToolCall("tu1", "bash", {"command": "ls"})])
        self.assertEqual(turn.usage, {"input_tokens": 110, "cached_input_tokens": 100, "output_tokens": 5})
        provider.add_tool_results([ToolResult(turn.calls[0], 1, "boom")])
        final = provider.step()
        self.assertEqual((final.text, final.calls, final.stop), ("done", [], "end_turn"))

        first, second = client.requests
        self.assertEqual(first["model"], "claude-opus-5-5")
        self.assertEqual(first["system"], "sys")
        self.assertEqual(first["output_config"], {"effort": "medium"})
        self.assertNotIn("fallbacks", first)  # never mix models inside a measured run
        self.assertNotIn("thinking", first)  # adaptive is the default; disabled would 400
        # the assistant turn goes back unchanged (thinking block included), results in one user message
        self.assertEqual(second["messages"][1]["content"][0], {"type": "thinking", "thinking": "", "signature": "sig"})
        self.assertEqual(second["messages"][2], {"role": "user", "content": [
            {"type": "tool_result", "tool_use_id": "tu1", "content": "exit_code=1\nboom", "is_error": True},
        ]})

    def test_refusal_runs_no_tools(self):
        client = FakeClaudeClient([claude_reply(
            [{"type": "tool_use", "id": "tu1", "name": "bash", "input": {"command": "rm -rf /"}}], stop="refusal")])
        provider = ClaudeProvider(client=client)
        provider.start("sys", "do it")
        turn = provider.step()
        self.assertEqual((turn.calls, turn.stop), ([], "refusal"))

    def test_make_provider_rejects_unknown(self):
        with self.assertRaises(ValueError):
            make_provider("gpt")


class RunAgentTest(unittest.TestCase):
    def run_with(self, provider, **kwargs):
        with tempfile.TemporaryDirectory() as tmp:
            return runner.run_agent({"prompt": "task"}, Path(tmp), provider, None, **kwargs)

    def test_claude_loop_stops_on_marker_in_command(self):
        client = FakeClaudeClient([
            claude_reply([{"type": "tool_use", "id": "a", "name": "bash", "input": {"command": "echo hi"}}]),
            claude_reply([{"type": "tool_use", "id": "b", "name": "bash", "input": {"command": f"echo {MARKER}"}}]),
        ])
        run = self.run_with(ClaudeProvider(client=client))
        self.assertEqual((run["stop_reason"], run["provider"], run["model"]), ("completion-marker", "claude", "claude-opus-5-5"))
        self.assertEqual([b["output"].strip() for b in run["bash_outputs"]], ["hi", MARKER])
        self.assertEqual(run["tokens"]["output_tokens"], 10)

    def test_deepseek_loop_final_answer_and_ceiling(self):
        provider = DeepSeekProvider(api_key="test")
        with mock.patch.object(driver, "chat", side_effect=[deepseek_reply("", [("c1", "echo x")]), deepseek_reply("all done")]):
            run = self.run_with(provider)
        self.assertEqual((run["stop_reason"], run["final_message"]), ("final-answer", "all done"))
        with mock.patch.object(driver, "chat", return_value=deepseek_reply("", [("c1", "echo x")], prompt=1000)):
            run = self.run_with(DeepSeekProvider(api_key="test"), token_ceiling=500)
        self.assertEqual((run["status"], run["stop_reason"]), ("budget-aborted", "token-ceiling"))

    def test_claude_refusal_is_recorded(self):
        client = FakeClaudeClient([claude_reply([{"type": "text", "text": "no"}], stop="refusal")])
        run = self.run_with(ClaudeProvider(client=client))
        self.assertEqual(run["stop_reason"], "refusal")


class RedactionTest(unittest.TestCase):
    def test_hyphenated_anthropic_keys_are_scrubbed(self):
        text = "ANTHROPIC_API_KEY=sk-ant-api03-AbCdEf_123-xyz456789012345 and sk-abcdefghijklmnop1234"
        scrubbed = wb_eval.redact_secrets(text)
        self.assertNotIn("AbCdEf", scrubbed)
        self.assertNotIn("abcdefghijklmnop", scrubbed)


if __name__ == "__main__":
    unittest.main()
