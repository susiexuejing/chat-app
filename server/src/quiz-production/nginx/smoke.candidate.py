"""Local TLS and Unix socket routing only; no real users or SMS."""
import http.client
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import socket
import ssl
import subprocess
import tempfile
import threading
import time


class Fixture(HTTPServer):
    address_family = socket.AF_UNIX

    def server_bind(self):
        self.socket.bind(self.server_address)


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        code = 401 if (
            self.path == "/ceshi/api/auth/v1/verify"
            and self.headers["Host"] == "ceshi.douhaoyu.cn"
            and self.headers["X-Forwarded-Proto"] == "https"
            and self.headers["Origin"] == "https://ceshi.douhaoyu.cn"
            and self.rfile.read(int(self.headers["Content-Length"])) == b"{}"
        ) else 404
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(b'{"status":"fixture"}')

    def log_message(self, *args):
        pass


with tempfile.TemporaryDirectory(prefix="ceshi-edge-") as path:
    d = Path(path)
    source = Path(__file__).with_name("ceshi.production.conf.candidate").read_text()
    s = source.replace("listen 443 ssl;", f"listen unix:{d}/edge.sock ssl;")
    s = s.replace("/etc/letsencrypt/live/ceshi.douhaoyu.cn/", f"{d}/")
    s = s.replace("/opt/ef-ceshi-production/", f"{d}/")
    s = s.replace("/run/ef-quiz-production/http.sock", f"{d}/backend.sock")
    s = s.replace("/var/log/nginx/ef-ceshi-production.error.log", f"{d}/error.log")
    (d/"nginx.conf").write_text(
        "daemon off; master_process off; pid nginx.pid; error_log stderr; events {} "
        "http { include /etc/nginx/mime.types; "
        "client_body_temp_path client_body; proxy_temp_path proxy_tmp; "
        "fastcgi_temp_path fastcgi_tmp; uwsgi_temp_path uwsgi_tmp; scgi_temp_path scgi_tmp; " + s + " }\n"
    )
    for file, body in (
        ("frontend/index.html", "fixture question list"),
        ("frontend/_expo/static/js/web/entry-ab.js", "fixture js"),
        ("frontend/_expo/static/css/global-ab.css", "fixture css"),
        ("legal/privacy.html", "fixture notice"),
    ):
        target = d/file
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(body)
    subprocess.run([
        "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
        "-subj", "/CN=ceshi.douhaoyu.cn", "-addext", "subjectAltName=DNS:ceshi.douhaoyu.cn",
        "-keyout", str(d/"privkey.pem"), "-out", str(d/"fullchain.pem"),
    ], check=True, capture_output=True)
    context = ssl.create_default_context(cafile=str(d/"fullchain.pem"))

    def check(url, code, expected=None, method="GET", headers=None):
        with socket.socket(socket.AF_UNIX) as plain:
            plain.settimeout(5)
            plain.connect(str(d/"edge.sock"))
            with context.wrap_socket(plain, server_hostname="ceshi.douhaoyu.cn") as sock:
                hdr = {"Host": "ceshi.douhaoyu.cn", "Connection": "close", **(headers or {})}
                wire = f"{method} {url} HTTP/1.1\r\n" + "".join(f"{k}: {v}\r\n" for k, v in hdr.items())
                sock.sendall((wire + "\r\n" + ("{}" if method == "POST" else "")).encode())
                r = http.client.HTTPResponse(sock)
                r.begin()
                body = r.read()
                assert r.status == code, (url, r.status, body[:100])
                if expected is not None:
                    assert expected in body, (url, body[:100])
                return dict(r.getheaders())

    args = ["nginx", "-e", "stderr", "-p", str(d)+"/", "-c", str(d/"nginx.conf")]
    subprocess.run([*args, "-t"], check=True)
    edge = subprocess.Popen(args)
    try:
        for _ in range(50):
            if edge.poll() is not None:
                raise RuntimeError("fixture Nginx exited")
            if (d/"edge.sock").is_socket():
                break
            time.sleep(0.05)
        assert check("/", 302)["Location"] == "/ceshi/"
        for route in ["/ceshi/", "/ceshi/login/"]:
            assert check(route, 200, b"fixture question list")["Cache-Control"] == "no-store"
        check("/ceshi/_expo/static/js/web/entry-ab.js", 200, b"fixture js")
        check("/ceshi/_expo/static/css/global-ab.css", 200, b"fixture css")
        check("/ceshi/legal/privacy.html", 200, b"fixture notice")
        check("/chat", 404)
        check("/ceshi/unpublished", 404)
        check("/ceshi/", 421, headers={"Host":"chat.douhaoyu.cn"})
        check("/ceshi/api/auth/v1/result", 503, b'"try-again"')
        with Fixture(str(d/"backend.sock"), Handler) as fixture:
            thr = threading.Thread(target=fixture.serve_forever, daemon=True)
            thr.start()
            try:
                result = check("/ceshi/api/auth/v1/verify", 401, b'"fixture"', method="POST",
                               headers={"Origin":"https://ceshi.douhaoyu.cn",
                                        "Content-Type":"application/json","Content-Length":"2"})
                assert result["Cache-Control"] == "no-store"
            finally:
                fixture.shutdown()
                thr.join()
        print("Candidate TLS front door, isolated routes, and fixture Unix upstream verified.")
    finally:
        edge.terminate()
        edge.wait(timeout=5)
