from langchain_huggingface import HuggingFaceEmbeddings
from langchain_ollama import ChatOllama, OllamaEmbeddings
from langchain_chroma import Chroma
from langchain_core.prompts import ChatPromptTemplate

from langchain_core.runnables import RunnablePassthrough, RunnableParallel
from langchain_core.output_parsers import StrOutputParser

from app.core.config import settings

embedding_model = HuggingFaceEmbeddings(model_name="jhgan/ko-sroberta-multitask")
vectorstore = Chroma(persist_directory="./data/chroma_langchain_db", 
    collection_name="coopsense", embedding_function=embedding_model)
retriever = vectorstore.as_retriever(search_kwargs={"k": 4}) 

llm = ChatOllama( base_url=settings.ollama_url, 
    sync_client_kwargs={"timeout": 60},
    async_client_kwargs={"timeout": 120}, model="qwen2.5", temperature=0) # 환각 억제를 위해 temperature=0

template = """당신은 사내 문서를 안내하는 어시스턴트입니다.
반드시 아래 [참고 문서]에 있는 내용만을 바탕으로 정확하게 답변하세요.
문서에 없는 내용은 추측하지 말고 "제공된 문서에서 해당 내용을 찾을 수 없습니다."라고 답하세요.

[참고 문서]
{context}

질문: {question}
답변:"""

prompt = ChatPromptTemplate.from_template(template)

def format_docs(docs):
    return "\n\n".join(f"[출처: {doc.metadata.get('page', 0)+1}페이지]\n{doc.page_content}" for doc in docs)

# 3. RAG 체인 실행
rag_chain = RunnableParallel(
    {"context": retriever, "question": RunnablePassthrough()}
).assign(
    answer=(
        RunnablePassthrough.assign(context=lambda x: format_docs(x["context"]))
        | prompt
        | llm
        | StrOutputParser()
    )
)
