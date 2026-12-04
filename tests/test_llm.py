from types import SimpleNamespace

URL = "/api/v1/llm/stream"


async def fake_astream(question):
    yield {"context": [SimpleNamespace(metadata={"page": page}) for page in (6, 2, 6)]}
    for token in ("안녕", "하세요"):
        yield {"answer": token}


def test_stream(client, monkeypatch):
    """답변 조각, 페이지 번호, 종료 신호가 순서대로 온다."""
    monkeypatch.setattr(
        "app.routers.llm.service.rag_chain", SimpleNamespace(astream=fake_astream)
    )
    response = client.post(URL, json={"question": "질문"})
    assert response.status_code == 200
    assert response.headers["content-type"] == "text/event-stream; charset=utf-8"
    assert response.headers["cache-control"] == "no-cache"
    assert response.headers["x-accel-buffering"] == "no"
    assert response.text == (
        'data: {"type": "token", "content": "안녕"}\n\n'
        'data: {"type": "token", "content": "하세요"}\n\n'
        'data: {"type": "sources", "pages": [3, 7]}\n\n'
        "data: [DONE]\n\n"
    )


def test_question_is_required(client):
    assert client.post(URL, json={}).status_code == 422
