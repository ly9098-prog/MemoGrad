from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
NGINX_CONFIGS = [
    ROOT / "deploy" / "nginx" / "nginx.conf.template",
    ROOT / "backend" / "docker" / "nginx.conf",
]


@pytest.mark.parametrize("path", NGINX_CONFIGS, ids=lambda p: str(p.relative_to(ROOT)))
def test_nginx_overwrites_forwarded_for_with_remote_addr(path: Path):
    text = path.read_text(encoding="utf-8")
    lines = [
        line.strip()
        for line in text.splitlines()
        if "X-Forwarded-For" in line and not line.strip().startswith("#")
    ]
    assert lines, "no X-Forwarded-For directive found"
    assert "$proxy_add_x_forwarded_for" not in text
    assert all(line == "proxy_set_header X-Forwarded-For $remote_addr;" for line in lines)


def _location_blocks(text: str) -> list[str]:
    """Static check only: split on `location` and take each block up to its closing brace."""
    lines = [ln for ln in text.splitlines() if not ln.strip().startswith("#")]
    blocks, current, depth = [], None, 0
    for ln in lines:
        s = ln.strip()
        if current is None and s.startswith("location "):
            current, depth = [], 0
        if current is not None:
            current.append(s)
            depth += s.count("{") - s.count("}")
            if depth <= 0 and "}" in s:
                blocks.append("\n".join(current))
                current = None
    return blocks


@pytest.mark.parametrize("path", NGINX_CONFIGS, ids=lambda p: str(p.relative_to(ROOT)))
def test_every_proxy_pass_location_sets_forwarded_for(path: Path):
    proxied = [b for b in _location_blocks(path.read_text(encoding="utf-8")) if "proxy_pass" in b]
    assert proxied
    for block in proxied:
        assert "proxy_set_header X-Forwarded-For $remote_addr;" in block, block


def test_nginx_adds_no_cache_for_frontend_html_documents():
    """Prevent stale documents after either Next.js frontend image is rebuilt.

    Both the user Web and Admin are separate Next.js applications. Their
    HTML/RSC documents must not stay heuristically cached after an image
    replacement, while hash-addressed static assets keep their cache.
    """
    text = (
        ROOT / "deploy" / "nginx" / "nginx.conf.template"
    ).read_text(encoding="utf-8")
    body = "\n".join(
        line for line in text.splitlines() if not line.strip().startswith("#")
    )
    assert "map $upstream_http_content_type $frontend_doc_cache_control" in body
    # 文档类 Content-Type（带 charset 后缀，须前缀正则）映射为 no-cache
    assert '~*^text/html' in body and '"no-cache"' in body
    assert '~*^text/x-component' in body and '"no-cache"' in body
    # server 级下发（不在任何 location 块内）；空值不发头，chunk/API 响应不受影响
    assert "add_header Cache-Control $frontend_doc_cache_control always;" in body
    location_blocks = _location_blocks(body)
    assert location_blocks, "no location blocks parsed"
    assert not any(
        "add_header Cache-Control $frontend_doc_cache_control" in block
        for block in location_blocks
    )


def test_nginx_keeps_user_admin_and_api_domains_separate():
    text = (
        ROOT / "deploy" / "nginx" / "nginx.conf.template"
    ).read_text(encoding="utf-8")
    body = "\n".join(
        line for line in text.splitlines() if not line.strip().startswith("#")
    )

    assert "server_name ${PRODUCTION_DOMAIN};" in body
    assert "server_name admin.${PRODUCTION_DOMAIN};" in body
    assert "server_name api.${PRODUCTION_DOMAIN};" in body
    assert "return 301 https://${PRODUCTION_DOMAIN}$request_uri;" in body
    assert "location ^~ /api/admin/ {" in body
    assert "location ^~ /api/v1/ {" in body
    assert "proxy_pass http://user_frontend;" in body
    assert "proxy_pass http://admin_frontend;" in body


def test_user_admin_proxy_allows_only_five_read_routes():
    text = (ROOT / "deploy/nginx/nginx.conf.template").read_text(encoding="utf-8")
    mapping = text.split('map "$request_method:$uri" $user_admin_read_allowed {', 1)[1]
    mapping = mapping.split("}", 1)[0]
    allowed_patterns = [
        line.strip().split()[0]
        for line in mapping.splitlines()
        if line.strip().startswith("~")
    ]
    assert allowed_patterns == [
        "~^GET:/api/admin/v1/questions$",
        "~^GET:/api/admin/v1/questions/subject-options$",
        "~^GET:/api/admin/v1/questions/[1-9][0-9]*$",
        "~^GET:/api/admin/v1/knowledge/subjects$",
        "~^GET:/api/admin/v1/knowledge/graph$",
    ]
    user_host = text.split("server_name ${PRODUCTION_DOMAIN};", 1)[1]
    user_host = user_host.split("server_name admin.${PRODUCTION_DOMAIN};", 1)[0]
    guarded_proxy = next(
        block for block in _location_blocks(user_host)
        if block.startswith("location ^~ /api/admin/ {")
    )
    assert "if ($user_admin_read_allowed = 0)" in guarded_proxy
    assert "return 404;" in guarded_proxy
    assert "proxy_pass http://backend;" in guarded_proxy


def _nginx_size(value: str) -> int:
    units = {"k": 1024, "m": 1024**2, "g": 1024**3}
    suffix = value[-1].lower()
    return int(value[:-1]) * units[suffix] if suffix in units else int(value)


def test_internal_artifact_body_limit_covers_the_hex_upload_wire_size():
    """nginx must not be stricter than the application's own artifact limit.

    The worker uploads artifacts as hex-encoded JSON (two characters per decoded
    byte), so the wire body is about twice ``OCR_WORKER_ARTIFACT_MAX_BYTES``. A
    64M limit was below the application's 128MB+4K allowance and returned 413
    for uploads the app would have accepted.
    """
    from app.core.config import settings

    app_limit = settings.OCR_WORKER_ARTIFACT_MAX_BYTES * 2 + 4096
    text = (ROOT / "deploy/nginx/nginx.conf.template").read_text(encoding="utf-8")
    # The admin host answers this prefix with 404 and has no proxy/body limit;
    # only the proxying locations under the apex and api host are relevant.
    internal_blocks = [
        block for block in _location_blocks(text)
        if block.startswith("location ^~ /api/internal/ {")
        and "proxy_pass" in block
    ]
    assert len(internal_blocks) == 2, internal_blocks
    for block in internal_blocks:
        sizes = [
            _nginx_size(line.split()[1].rstrip(";"))
            for line in block.splitlines()
            if line.startswith("client_max_body_size ")
        ]
        assert len(sizes) == 1, block
        assert sizes[0] >= app_limit, (sizes[0], app_limit)
