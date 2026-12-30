"""응답 시간을 DEBUG 로그로 남기는 ChatOllama. 질문과 답변은 남기지 않는다."""

import logging
from contextvars import ContextVar
from time import perf_counter
from typing import Any

from langchain_core.callbacks import AsyncCallbackManagerForLLMRun
from langchain_core.messages import AIMessage, BaseMessage
from langchain_core.outputs import ChatResult
from langchain_ollama import ChatOllama

logger = logging.getLogger(__name__)

# 지금 처리하는 채팅 메시지의 ID. 채팅 워커가 정한다.
llm_message_id: ContextVar[object] = ContextVar("llm_message_id", default="-")


class TimedChatOllama(ChatOllama):
    """호출마다 LLM이 응답한 시간을 남긴다. 용도는 tags다. 문서 검색 시간은 들어가지 않는다."""

    # LangChain이 인자 이름을 보고 run_manager를 넘기므로 부모와 같은 인자를 적는다.
    async def _agenerate(
        self,
        messages: list[BaseMessage],
        stop: list[str] | None = None,
        run_manager: AsyncCallbackManagerForLLMRun | None = None,
        **kwargs: Any,
    ) -> ChatResult:
        started = perf_counter()
        outcome = "성공"
        usage: Any = None
        try:
            result = await super()._agenerate(messages, stop, run_manager, **kwargs)
            message = result.generations[0].message
            if isinstance(message, AIMessage):
                usage = message.usage_metadata
            return result
        except BaseException as exc:
            # 시간 초과는 취소(CancelledError)로 온다.
            outcome = type(exc).__name__
            raise
        finally:
            logger.debug(
                "LLM 응답 id=%s 용도=%s 시간=%.1f초 결과=%s 입력토큰=%s 출력토큰=%s",
                llm_message_id.get(),
                ",".join(self.tags or []) or "-",
                perf_counter() - started,
                outcome,
                usage["input_tokens"] if usage else "-",
                usage["output_tokens"] if usage else "-",
            )
