class DomainError(Exception):
    """서비스 계층 예외의 부모. main.py의 핸들러가 HTTP 응답으로 바꾼다."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


class BadRequestError(DomainError):
    """요청이 올바르지 않음"""


class UnauthorizedError(DomainError):
    """로그인이 필요함"""

    def __init__(self, message: str = "로그인이 필요합니다.") -> None:
        super().__init__(message)


class ForbiddenError(DomainError):
    """권한이 없음"""


class NotFoundError(DomainError):
    """대상을 찾을 수 없음"""


class ConflictError(DomainError):
    """비즈니스 규칙 위반"""
