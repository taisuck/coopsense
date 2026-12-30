from typing import Any

import chromadb
from langchain_chroma import Chroma
from langchain_core.documents import Document
from langchain_core.output_parsers import StrOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import RunnableParallel, RunnablePassthrough
from langchain_huggingface import HuggingFaceEmbeddings

from app.core.config import settings
from app.core.timed_llm import TimedChatOllama

# 원격 Chroma 접속. 만들 때 서버에 tenant와 database가 있는지 확인하므로,
# 서버에 접속할 수 없으면 앱이 시작되지 않는다.
client = chromadb.HttpClient(
    host=settings.chroma_db_host,
    port=settings.chroma_db_port,
    tenant=settings.chroma_db_tenant,
    database=settings.chroma_db_database,
)

# 질문은 여기서 임베딩해서 보낸다. 문서를 넣을 때와 같은 모델이어야 검색이 맞는다.
embedding_model = HuggingFaceEmbeddings(model_name="jhgan/ko-sroberta-multitask")
vectorstore = Chroma(
    client=client,
    collection_name=settings.chroma_db_collection_name,
    embedding_function=embedding_model,
)
retriever = vectorstore.as_retriever(search_kwargs={"k": 4})

# 전체 처리 시간 제한은 채팅 워커가 LLM_TIMEOUT_SECONDS로 건다.
# HTTP 클라이언트가 먼저 끊지 않도록 그보다 조금 길게 잡는다.
OLLAMA_TIMEOUT_SECONDS = settings.llm_timeout_seconds + 30

llm = TimedChatOllama(
    base_url=settings.ollama_url,
    sync_client_kwargs={"timeout": OLLAMA_TIMEOUT_SECONDS},
    async_client_kwargs={"timeout": OLLAMA_TIMEOUT_SECONDS},
    model="qwen2.5",
    temperature=0,  # 환각 억제를 위해 temperature=0
    tags=["문서"],  # 응답 시간 로그의 용도
)

template = """당신은 사내 문서를 안내하는 어시스턴트입니다.
반드시 아래 [참고 문서]에 있는 내용만을 바탕으로 정확하게 답변하세요.
문서에 없는 내용은 추측하지 말고 "제공된 문서에서 해당 내용을 찾을 수 없습니다."라고 답하세요.

[참고 문서]
{context}

질문: {question}
답변:"""

prompt = ChatPromptTemplate.from_template(template)


def format_docs(docs: list[Document]) -> str:
    return "\n\n".join(
        f"[출처: {doc.metadata.get('page', 0) + 1}페이지]\n{doc.page_content}"
        for doc in docs
    )


def _format_context(x: dict[str, Any]) -> str:
    return format_docs(x["context"])


# RAG 체인. 결과는 {"context": 검색된 문서 목록, "question": 질문, "answer": 답변}
rag_chain = RunnableParallel(
    {"context": retriever, "question": RunnablePassthrough()}
).assign(
    answer=(
        RunnablePassthrough.assign(context=_format_context)
        | prompt
        | llm
        | StrOutputParser()
    )
)
