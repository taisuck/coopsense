from langchain_chroma import Chroma
from langchain_community.document_loaders import PyPDFLoader
# from langchain_community.embeddings import HuggingFaceEmbeddings
from langchain_huggingface import HuggingFaceEmbeddings
from chromadb.utils.embedding_functions import SentenceTransformerEmbeddingFunction

from langchain_text_splitters import RecursiveCharacterTextSplitter
import hashlib
from langchain_core.documents import Document

import os
from pathlib import Path

import chromadb
from dotenv import load_dotenv

from utils.ocr_loader import load_pdf_with_ocr

# 앱과 같은 원격 Chroma 설정(CHROMA_DB_*)을 app/.env에서 읽는다. 이미 있는 환경 변수가 우선한다.
load_dotenv(Path(__file__).resolve().parent.parent / "app" / ".env")

# pages = load_pdf_with_ocr(r"./init/init_data.pdf")
pages = load_pdf_with_ocr(r"./init_data.pdf")

# 2. 텍스트 분할 (문단, 줄바꿈 등을 기준으로 자연스럽게 분할)
text_splitter = RecursiveCharacterTextSplitter(
    chunk_size=600, chunk_overlap=100
)
print(f"총 {len(pages)}개의 페이지로 로드되었습니다.")
splits = text_splitter.split_documents(pages)

# # 3. 한국어 성능이 좋은 로컬 임베딩 모델 설정 (또는 OpenAIEmbeddings 사용 가능)
# embedding_model = HuggingFaceEmbeddings(model_name="jhgan/ko-sroberta-multitask")
ef = SentenceTransformerEmbeddingFunction(model_name="jhgan/ko-sroberta-multitask")


def make_id(d):
    key = f'{d.metadata.get("source")}|{d.metadata.get("page")}|{d.page_content}'
    return hashlib.sha256(key.encode("utf-8")).hexdigest()

unique = {make_id(c): c for c in splits}


print(f"총 {len(splits)}개의 텍스트 조각이 생성되었습니다.")
# # 4. ChromaDB에 저장
# vectorstore = Chroma.from_documents(
#     # documents=splits,

#     documents=list(unique.values()),
#     ids=list(unique.keys()),
#     collection_name="coopsense",
#     embedding=embedding_model,
#     persist_directory="./data/chroma_langchain_db",
# )

client = chromadb.HttpClient(
    host=os.environ["CHROMA_DB_HOST"],
    port=int(os.environ.get("CHROMA_DB_PORT", "8000")),
    tenant=os.environ.get("CHROMA_DB_TENANT", "default_tenant"),
    database=os.environ.get("CHROMA_DB_DATABASE", "default_database"),
)
col = client.get_or_create_collection(
    name=os.environ.get("CHROMA_DB_COLLECTION_NAME", "coopsense"),
    embedding_function=ef,
)
col.add(
    documents=[d.page_content for d in unique.values()],
    metadatas=[d.metadata for d in unique.values()],
    ids=list(unique.keys()),
)


print("저장 완료!")

# 5. 검색 테스트
# docs = vectorstore.similarity_search("산란계", k=3)
# for doc in docs:
#   print(f"[페이지 {doc.metadata['page']}] {doc.page_content[:500]}...")
