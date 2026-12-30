"""LLM 응답 시간 로그 (#111)"""

import asyncio
import logging
import re
from types import SimpleNamespace
from typing import Any

import httpx
import pytest
from bson import ObjectId
from langchain_core.messages import AIMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from langchain_ollama import ChatOllama

from app.core.timed_llm import TimedChatOllama, llm_message_id
from app.routers.chat import followup, stock_answer, worker
from app.routers.chat.models import ChatMessage
from app.routers.chat.worker import ChatWorker

SECRET = "비밀 질문"


@pytest.fixture
def model(monkeypatch) -> TimedChatOllama:
    """실제 모델과 같은 클래스. 앱의 LLM을 이것으로 바꾼다."""
    llm = TimedChatOllama(base_url="http://localhost:1", model="m", tags=["문서"])
    monkeypatch.setattr(followup.rag_chain, "llm", llm, raising=False)
    return llm


def reply(monkeypatch, *, delay: float = 0, error: Exception | None = None) -> None:
    async def generate(self, messages, stop, run_manager, **kwargs) -> ChatResult:
        assert run_manager is not None
        await asyncio.sleep(delay)
        if error:
            raise error
        usage = {"input_tokens": 12, "output_tokens": 3, "total_tokens": 15}
        message = AIMessage(SECRET, usage_metadata=usage)
        return ChatResult(generations=[ChatGeneration(message=message)])

    monkeypatch.setattr(ChatOllama, "_agenerate", generate)


def logs(caplog) -> list[str]:
    return [r.getMessage() for r in caplog.records if r.name == "app.core.timed_llm"]


def test_success(model, monkeypatch, caplog) -> None:
    """문서, 이어 묻기, 시세의 호출이 용도와 함께 남고 내용은 남지 않는다."""
    caplog.set_level(logging.DEBUG, logger="app")
    reply(monkeypatch, delay=0.2)

    async def scenario() -> None:
        llm_message_id.set("m1")
        await model.ainvoke(SECRET)
        await followup.build_llm().ainvoke(SECRET)
        # 시세는 도구를 붙여 부른다.
        await stock_answer.build_llm().bind_tools([]).ainvoke(SECRET)

    asyncio.run(scenario())
    found = logs(caplog)
    assert len(found) == 3
    for text, purpose in zip(found, ["문서", "이어 묻기", "시세"], strict=True):
        assert re.fullmatch(
            rf"LLM 응답 id=m1 용도={purpose} 시간=0\.[2-9]초 결과=성공 "
            "입력토큰=12 출력토큰=3",
            text,
        )
    assert SECRET not in caplog.text


def test_failure(model, monkeypatch, caplog) -> None:
    """오류와 시간 초과도 걸린 시간을 남기고, 예외는 그대로 올린다."""
    caplog.set_level(logging.DEBUG, logger="app")
    reply(monkeypatch, error=httpx.ConnectError(SECRET))
    with pytest.raises(httpx.ConnectError):
        asyncio.run(model.ainvoke("글"))

    reply(monkeypatch, delay=60)

    async def timeout() -> None:
        async with asyncio.timeout(0.05):
            await model.ainvoke("글")

    with pytest.raises(TimeoutError):
        asyncio.run(timeout())
    failed, cancelled = logs(caplog)
    assert "결과=ConnectError 입력토큰=- 출력토큰=-" in failed
    assert "결과=CancelledError" in cancelled
    assert SECRET not in failed


def test_worker_sets_message_id(model, monkeypatch, caplog) -> None:
    """함께 처리하는 질문의 로그에 각자의 ID가 남는다."""
    caplog.set_level(logging.DEBUG, logger="app")
    reply(monkeypatch, delay=0.05)

    async def generate(question: str) -> tuple[str, list[int]]:
        await model.ainvoke(question)
        return "답", []

    ids = [ObjectId(), ObjectId()]

    async def claim(message_id):
        return ChatMessage(id=message_id, user_id=ObjectId(), question="글")

    async def complete(message_id, answer, pages):
        return None

    monkeypatch.setattr(worker, "generate_answer", generate)
    messages: Any = SimpleNamespace(claim=claim, complete=complete)
    mqtt: Any = SimpleNamespace(publish=lambda topic, payload: None)
    chat = ChatWorker(messages, mqtt)

    async def scenario() -> None:
        await asyncio.gather(*(chat.process(message_id) for message_id in ids))

    asyncio.run(scenario())
    found = [re.search(r"id=(\w+)", text)[1] for text in logs(caplog)]
    assert sorted(found) == sorted(map(str, ids))
