"""API 키별 분당 도구 호출 수. API가 단일 프로세스이므로 메모리에서 센다."""

import math
from collections import defaultdict, deque
from time import monotonic

WINDOW_SECONDS = 60

# 키 ID -> 받아들인 호출의 시각
calls: defaultdict[str, deque[float]] = defaultdict(deque)


def acquire(key_id: str, per_minute: int) -> int | None:
    """호출을 세고 None을 돌려준다. 한도를 넘었으면 세지 않고 기다릴 초를 돌려준다.

    확인과 기록 사이에 await가 없으므로 잠금이 필요 없다.
    """
    now = monotonic()
    recent = calls[key_id]
    while recent and now - recent[0] >= WINDOW_SECONDS:
        recent.popleft()
    if len(recent) >= per_minute:
        return math.ceil(WINDOW_SECONDS - (now - recent[0]))
    recent.append(now)
    return None
