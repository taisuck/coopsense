# coopsense API 이미지
# 빌드 (프로젝트 루트에서):
#   bash scripts/build-api-base.sh   # 패키지와 임베딩 모델을 담은 베이스 이미지 (없을 때만 빌드한다)
#   docker build -f app/Dockerfile -t coopsense-api .
ARG BASE_IMAGE=coopsense-api-base:latest
FROM ${BASE_IMAGE}

# 환경 변수, 작업 폴더(/srv), 실행 계정(appuser)은 app/Dockerfile.base에서 정한다.
COPY --chown=appuser:appuser app ./app
# RAG 벡터 DB는 원격 Chroma 서버에 있다 (app/.env의 CHROMA_DB_*).

EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
