import importlib.util
from pathlib import Path

from fastapi import APIRouter, FastAPI

SCRIPT = Path(__file__).resolve().parents[2] / "deploy/scripts/inspect-api-routes.py"
SPEC = importlib.util.spec_from_file_location("route_inspection", SCRIPT)
inspection = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(inspection)


def test_final_paths_include_nested_router_prefixes():
    app = FastAPI()
    inner = APIRouter()

    @inner.get("/wechat/capabilities")
    def capabilities():
        return {"enabled": False}

    outer = APIRouter(prefix="/auth")
    outer.include_router(inner)
    app.include_router(outer, prefix="/api/v1")
    assert inspection.collect_routes(app, "wechat") == [
        "/api/v1/auth/wechat/capabilities"
    ]
    assert inspection.collect_routes(app, "missing") == []


def test_inspection_does_not_read_private_route_objects():
    class Application:
        @property
        def routes(self):
            raise AssertionError("Private route wrappers must not be inspected")

        def openapi(self):
            return {"paths": {"/b": {}, "/a": {}}}

    assert inspection.collect_routes(Application()) == ["/a", "/b"]
