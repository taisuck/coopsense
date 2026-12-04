from pathlib import Path

import yaml

from app.main import app


def test_routes_match_design():
    """설계 문서의 경로, operationId, 응답 코드가 모두 구현되었는지 확인한다."""
    actual = app.openapi()["paths"]
    for name in ("openapi.yml", "openapi-admin.yml"):
        spec = yaml.safe_load(Path("docs", name).read_text(encoding="utf-8"))
        for path, operations in spec["paths"].items():
            for method, operation in operations.items():
                if method == "parameters":
                    continue
                implemented = actual[f"/api/v1{path}"][method]
                assert implemented["operationId"] == operation["operationId"]
                assert set(operation["responses"]) <= set(implemented["responses"])
