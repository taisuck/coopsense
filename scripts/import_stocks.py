"""한국투자증권 종목 마스터 파일을 받아 stocks 컬렉션에 넣는다.

실행 (프로젝트 루트에서):
    python -m scripts.import_stocks            # 받아서 DB에 반영
    python -m scripts.import_stocks --dry-run  # DB에 쓰지 않고 건수만 확인

- 접속 정보는 app/.env의 MONGODB_URL, MONGODB_DB를 쓴다.
- 코스피·코스닥의 주식(보통주·우선주, 외국 주식, 예탁증서)만 넣는다.
  ETF, ETN, 펀드, 워런트 등은 넣지 않는다.
- 코드를 기준으로 덮어쓰므로 여러 번 실행해도 된다. 마스터에 없는 종목은 지우지 않는다.
"""

import argparse
import io
import zipfile

import httpx
from pymongo import MongoClient, UpdateOne

from app.core.config import settings

MASTER_URL = "https://new.real.download.dws.co.kr/common/master/{market}_code.mst.zip"

# 줄 끝의 고정 길이 영역(그룹코드 등) 길이. 줄바꿈 문자는 뺀 값이다.
TAIL_LENGTH = {"kospi": 227, "kosdaq": 221}

# 그룹코드: ST 주권, FS 외국주권, DR 예탁증서
STOCK_GROUPS = {"ST", "FS", "DR"}


def download(market: str) -> list[str]:
    """마스터 zip을 받아 줄 목록으로 돌려준다. 파일은 cp949로 인코딩되어 있다."""
    response = httpx.get(MASTER_URL.format(market=market), timeout=30)
    response.raise_for_status()
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        raw = archive.read(f"{market}_code.mst")
    return raw.decode("cp949").splitlines()


def parse(market: str, lines: list[str]) -> list[dict[str, str]]:
    """줄마다 단축코드(앞 9자리)와 한글 종목명(22번째 글자부터)을 꺼낸다."""
    tail = TAIL_LENGTH[market]
    stocks = []
    for line in lines:
        head, group = line[:-tail], line[-tail:][:2]
        if group not in STOCK_GROUPS:
            continue
        code, name = head[:9].strip(), head[21:].strip()
        if code and name:
            stocks.append({"code": code, "name": name})
    return stocks


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--dry-run", action="store_true", help="DB에 쓰지 않는다")
    args = parser.parse_args()

    stocks: dict[str, dict[str, str]] = {}
    for market in TAIL_LENGTH:
        parsed = parse(market, download(market))
        print(f"{market}: {len(parsed)}개")
        stocks.update({s["code"]: s for s in parsed})
    print(f"합계: {len(stocks)}개")
    if args.dry_run:
        return

    client: MongoClient = MongoClient(settings.mongodb_url)
    try:
        result = client[settings.mongodb_db].stocks.bulk_write(
            [
                UpdateOne({"code": code}, {"$set": stock}, upsert=True)
                for code, stock in stocks.items()
            ],
            ordered=False,
        )
    finally:
        client.close()
    print(
        f"추가 {result.upserted_count}개, 이름 변경 {result.modified_count}개, "
        f"변경 없음 {result.matched_count - result.modified_count}개"
    )


if __name__ == "__main__":
    main()
