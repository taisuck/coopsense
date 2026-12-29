"""질문이 시세 질문인지 나누고 종목과 기간을 찾는다. 설계는 docs/chat-stock.md 2~3장

DB와 LLM을 쓰지 않는 순수 함수만 둔다. 단어 목록은 이 파일에서만 고친다.
"""

import re
import unicodedata
from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass

from app.core.text import MAX_NAME_LENGTH, clean_name, one_line

# ---- 단어 목록 ----

STOCK_PHRASES = ("관심 종목", "관심 주식", "내 종목")
# "내 주식"은 "회사 내 주식 제도"처럼 앞이 이 말이면 종목 말로 보지 않는다.
INSIDE_PREFIXES = ("회사", "팀", "부서")
PRICE_WORDS = ("시세", "주가", "현재가", "등락률", "전일 대비")
# 시세 단어로 보지 않는 뒷말. "안전이 주가 되는 작업", "현재가 아니라 과거"
PRICE_EXCEPTIONS = {
    "주가": ("되", "된", "될", "됩", "됐", "돼"),
    "현재가": ("아니",),
}
# "이번 주가 마감인가요?"의 "주가"는 시세가 아니다. "이번 주 주가"는 시세다.
WEEK_PREFIXES = ("이번", "다음", "지난", "저번", "첫")
DOC_WORDS = ("문서", "규정", "절차", "양식", "매뉴얼", "신청", "방법", "계약")
FLOW_WORDS = ("흐름", "추이", "변화", "움직임", "변동")
# fmt: off
ADVICE_WORDS = (
    "사도", "사야", "살까", "팔까", "팔아", "매수", "매도", "추천", "투자",
    "전망", "예측", "예상", "오를", "내릴", "떨어질", "왜", "이유", "원인",
    "들어가도", "올라갈", "내려갈", "떨어지나", "떨어지겠", "오르나", "사면", "살 만", "손절", "익절",
    "목표가",
)
JOSA = (
    "은", "는", "이", "가", "을", "를", "의", "도", "만", "과", "와", "랑", "이랑",
    "하고", "나", "이나", "로", "으로", "에", "보다", "야", "이야", "요",
    "는요", "은요", "까지", "부터", "처럼", "만큼", "인데",
)
# 일반 단어와 겹치는 종목명. 시세 단어가 바로 뒤에 올 때만 종목으로 본다.
AMBIGUOUS_NAMES = {
    "대상", "진도", "전방", "한창", "남성", "동서", "대교", "태양", "화신", "선진",
    "서원", "서한", "국보", "동방", "신원", "세방", "백산", "삼일", "유니온", "나노",
    "레이", "db",
}
# 비교할 상대로 적었지만 종목이 아닌 말. "지난주와 비교", "최고가랑 비교"
NOT_STOCK_ENDS = (
    "주", "달", "월", "년", "해", "일", "날", "때", "분기", "기간", "어제", "그제",
    "오늘", "번", "과거", "최고", "최저", "평균", "시작", "끝", "가", "가격", "시세",
    "등락률", "흐름", "추이", "변화", "비교", "조회", "확인",
)
NOT_STOCK_STARTS = (
    "지난", "저번", "이번", "다음", "어제", "그제", "오늘", "작년", "올해", "전일", "전날",
    "전주", "전월", "전년", "한달", "일주일", "반년", "최고", "최저", "평균",
)
# fmt: on

# ---- 기간 ----

PERIODS = {
    ("개월", 1): "1m",
    ("개월", 3): "3m",
    ("개월", 12): "1y",
    ("년", 1): "1y",
    ("주", 1): "1w",
    ("일", 1): "1d",
    ("일", 7): "1w",
}
_SPAN = "|".join(("간", "동안", "치", *FLOW_WORDS))
_PRICE_SPAN = "시세|주가|등락률"
# "3개월 전체"와 "3개월 차트"는 지난 때를 가리키는 말이 아니다.
_NOT_AGO = "(?! ?(?:전(?!체)|차(?!트)"
PERIOD_PATTERN = re.compile(
    r"(?<!\d)(?<!\d[.,])(?P<count>\d+) ?(?:"
    rf"(?P<month>개월|달){_NOT_AGO}|러))"
    rf"|(?P<year>년){_NOT_AGO}|\d+ ?월))"
    rf"|(?P<week>주)(?=일|간| ?(?:{_SPAN}|비교|{_PRICE_SPAN}))"
    # "12월 16일 흐름", "16일 시세", "15일 16일 비교"는 날짜다.
    rf"|(?P<day>일)(?= ?(?:{_SPAN})))"
)
AFTER_MONTH = re.compile(r"\d ?월 ?$")


def _words(words: Iterable[str]) -> str:
    """단어 사이의 공백은 없어도 되는 정규식"""
    return "|".join(word.replace(" ", " ?") for word in words)


def _price_pattern() -> str:
    parts = []
    for word in PRICE_WORDS:
        after = "|".join(PRICE_EXCEPTIONS.get(word, ()))
        before = "".join(
            f"(?<!{prefix})(?<!{prefix} )" for prefix in WEEK_PREFIXES if word == "주가"
        )
        parts.append(
            before + word.replace(" ", " ?") + (f"(?! ?(?:{after}))" if after else "")
        )
    return "|".join(parts)


PRICE = re.compile(_price_pattern())
PRICE_START = re.compile(rf"(?<!\w)(?:{PRICE.pattern})")
_NOT_INSIDE = "".join(f"(?<!{prefix} )" for prefix in INSIDE_PREFIXES)
PHRASE_START = re.compile(rf"(?<!\w)(?:{_words(STOCK_PHRASES)}|{_NOT_INSIDE}내 ?주식)")
ADVICE_START = re.compile(rf"(?<!\w)(?:{_words(ADVICE_WORDS)})")
# 종목명 바로 뒤에 올 수 있는 것: 단어의 끝, 조사, 시세 단어
NAME_END = re.compile(rf"(?!\w)|(?:{'|'.join(JOSA)})(?!\w)|{PRICE.pattern}")
AMBIGUOUS_END = re.compile(rf"의? ?(?:{PRICE.pattern})")


JOINED_NEXT = re.compile(r"(?:(?:이랑|랑|하고|와|과)(?!\w)| ?vs\.?) ?(\w+)")
JOINED_WORD = re.compile(r"(?<!\w)(\w{2,}?)(?:(?:이랑|랑|하고|와|과)(?!\w)| ?vs(?!\w))")


@dataclass(frozen=True)
class FoundStock:
    code: str
    # 정규화한 질문에서 이름의 처음과 끝 자리
    start: int
    end: int


def normalize(text: str) -> str:
    """전각 문자, 대소문자, 공백의 차이를 없앤다."""
    # NFKC로 바꾼 뒤에 공백이 생길 수 있어 그 다음에 한 줄로 만든다.
    return one_line(unicodedata.normalize("NFKC", text)).casefold()


def build_index(stocks: Iterable[tuple[str | None, str]]) -> dict[str, str]:
    """(이름, 코드)로 find_stocks의 사전을 만든다. 같은 이름이면 뒤의 것을 쓴다."""
    index = {}
    for name, code in stocks:
        for text in (clean_name(name), code):
            if key := normalize(text or "").replace(" ", ""):
                index[key] = code
    return index


def build_aliases(
    watched: Iterable[tuple[str | None, str]], index: dict[str, str]
) -> dict[str, str]:
    """관심 종목의 이름에서 앞의 영문을 뗀 별칭. "SK하이닉스"를 "하이닉스"로도 찾는다.

    한글로 시작하는 3자 이상만 쓴다. 두 종목의 별칭이 같거나 index에 있는 정식 이름과 겹치면 쓰지 않는다.
    """
    aliases = []
    for name, code in watched:
        key = normalize(clean_name(name) or "").replace(" ", "")
        alias = re.sub("^[a-z]+", "", key)
        if alias != key and len(alias) >= 3 and "가" <= alias[0] <= "힣":
            aliases.append((alias, code))
    counts = Counter(alias for alias, _ in aliases)
    return {a: code for a, code in aliases if counts[a] == 1 and a not in index}


def find_stocks(text: str, index: dict[str, str]) -> list[FoundStock]:
    """정규화한 질문에서 종목을 앞에서부터 찾는다. 단어의 처음에서 가장 긴 이름을 쓴다."""
    # 공백을 뺀 글자마다 원래의 자리
    places = [i for i, char in enumerate(text) if char != " "]
    compact = text.replace(" ", "")
    found = []
    at = 0
    while at < len(places):
        place = places[at]
        length = 0
        if place == 0 or not _is_word(text[place - 1]):
            longest = min(MAX_NAME_LENGTH, len(places) - at)
            for size in range(longest, 0, -1):
                name = compact[at : at + size]
                if name not in index:
                    continue
                end = places[at + size - 1] + 1
                pattern = AMBIGUOUS_END if name in AMBIGUOUS_NAMES else NAME_END
                if pattern.match(text, end):
                    found.append(FoundStock(index[name], place, end))
                    length = size
                    break
        at += length or 1
    return found


def _is_word(char: str) -> bool:
    return char.isalnum() or char == "_"


def document_rule(text: str) -> int | None:
    """관심 종목을 몰라도 문서로 정해지는 규칙의 번호. 관심 종목을 봐야 하면 None."""
    if "문서에서" in text:
        return 1
    # 종목명에 붙은 시세 단어("삼성전자주가")가 있을 수 있어 자리를 보지 않고 찾는다.
    if _has_any(text, DOC_WORDS) and not PRICE.search(text):
        return 4
    return None


def classify(text: str, index: dict[str, str]) -> int:
    """규칙 번호를 돌려준다. 2와 3이면 시세 질문이고 나머지는 문서 질문이다."""
    if (rule := document_rule(text)) is not None:
        return rule
    stocks = find_stocks(text, index)
    has_stock = bool(stocks) or has_stock_phrase(text)
    has_price = PRICE_START.search(text) is not None or any(
        PRICE.match(text, stock.end) for stock in stocks
    )
    if has_stock and has_price:
        return 2
    if (has_stock or has_price) and not has_doc_word(text):
        return 3
    return 4


def has_stock_phrase(text: str) -> bool:
    return PHRASE_START.search(text) is not None


def has_doc_word(text: str) -> bool:
    return _has_any(text, DOC_WORDS)


def remove_names(text: str, stocks: Iterable[FoundStock]) -> str:
    """종목명 속의 단어("투자증권")를 다른 뜻으로 읽지 않도록 이름을 공백으로 바꾼다."""
    for stock in stocks:
        text = text[: stock.start] + " " * (stock.end - stock.start) + text[stock.end :]
    return text


def compares_other_stock(text: str, stock: FoundStock) -> bool:
    """찾은 종목을 다른 종목으로 보이는 말과 비교하는지. "지난주와 비교"는 아니다."""
    if "비교" not in text:
        return False
    # "삼성전자랑 하이닉 비교"
    if (match := JOINED_NEXT.match(text, stock.end)) and not _is_not_stock(match[1]):
        return True
    # "하이닉이랑 삼성전자 비교"
    others = JOINED_WORD.finditer(remove_names(text, [stock]))
    return any(not _is_not_stock(match[1]) for match in others)


def _is_not_stock(word: str) -> bool:
    return (
        word[0].isdigit()
        # "한 달"의 앞 단어. "한화"는 종목일 수 있다.
        or word in ("한", "두", "세")
        or word.startswith(NOT_STOCK_STARTS)
        or word.endswith(NOT_STOCK_ENDS)
    )


def asks_flow(text: str) -> bool:
    return _has_any(text, FLOW_WORDS)


def asks_advice(text: str) -> bool:
    return ADVICE_START.search(text) is not None


def _has_any(text: str, words: Iterable[str]) -> bool:
    return any(word in text for word in words)


def find_periods(text: str) -> list[str | None]:
    """숫자와 단위로 적은 기간을 중복 없이 찾는다. 지원하지 않는 기간은 None."""
    found: list[str | None] = []
    for match in PERIOD_PATTERN.finditer(text):
        # 단위가 넷이라 맞은 그룹의 이름으로 나눈다. "달"은 "개월"과 같다.
        unit = {"month": "개월", "year": "년", "week": "주", "day": "일"}[
            match.lastgroup or ""
        ]
        count = int(match["count"])
        if unit == "년" and count >= 100:
            continue
        if unit == "일" and AFTER_MONTH.search(text, 0, match.start()):
            continue
        found.append(PERIODS.get((unit, count)))
    return list(dict.fromkeys(found))
