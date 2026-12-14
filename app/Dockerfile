# coopsense API 이미지
# 빌드 (프로젝트 루트에서): docker build -f app/Dockerfile -t coopsense-api .
FROM python:3.14-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HF_HOME=/opt/hf-cache

WORKDIR /srv

# torch는 CPU 버전만 받아 이미지 크기를 줄인다.
COPY requirements.txt .
RUN pip install --no-cache-dir \
      --extra-index-url https://download.pytorch.org/whl/cpu \
      -r requirements.txt

# 임베딩 모델을 빌드할 때 미리 받아, 컨테이너가 시작할 때 다운로드하지 않게 한다.
RUN python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('jhgan/ko-sroberta-multitask')"

COPY app ./app
# RAG 벡터 DB (git에는 없으므로 빌드 전에 data/chroma_langchain_db가 있어야 한다)
COPY data ./data

# 루트 권한 없이 실행한다.
RUN useradd --create-home --uid 1000 appuser \
    && mkdir -p /srv/logs \
    && chown -R appuser:appuser /srv /opt/hf-cache
USER appuser

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
