import unicodedata

MAX_NAME_LENGTH = 40


def one_line(text: str) -> str:
    """제어·서식 문자와 줄바꿈을 공백으로 바꾸고 이어진 공백을 하나로 줄인다."""
    text = "".join(" " if unicodedata.category(c)[0] in "CZ" else c for c in text)
    return " ".join(text.split())


def clean_name(name: str | None) -> str | None:
    """외부에서 온 이름을 한 줄, 40자로 정리한다. 남은 글자가 없으면 None."""
    return one_line(name or "")[:MAX_NAME_LENGTH].rstrip() or None
