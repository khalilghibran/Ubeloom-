import argparse
import ipaddress
import json
import os
import platform
import re
import secrets
import socket
import subprocess
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Lock
from time import monotonic


ROOT = Path(__file__).resolve().parent
TTL = 600
MAX_PHOTO_BYTES = 2 * 1024 * 1024
NO_LAN = "No Wi-Fi address found. Restart the booth server with --lan-ip and your computer's Wi-Fi IPv4 address."
WSL_NAT = "Your phone cannot reach the default WSL network. Stop this server and run py booth_server.py in Windows PowerShell, then scan a new QR code."
PRIVATE_NETWORKS = tuple(map(ipaddress.IPv4Network, ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")))
SHARED_FILES = {
    "/styles.css": ("styles.css", "text/css"),
    "/assets/ubeloom-logo.png": ("assets/ubeloom-logo.png", "image/png"),
}
BOOTH_FILES = {
    "/": ("index.html", "text/html"),
    "/index.html": ("index.html", "text/html"),
    "/booth.js": ("booth.js", "text/javascript"),
    "/drive.js": ("drive.js", "text/javascript"),
    "/assets/strip.svg": ("assets/strip.svg", "image/svg+xml"),
    "/assets/strip-market.svg": ("assets/strip-market.svg", "image/svg+xml"),
    "/assets/strip-golden.svg": ("assets/strip-golden.svg", "image/svg+xml"),
    "/assets/ubeloom-frame-template.png": ("assets/ubeloom-frame-template.png", "image/png"),
    "/assets/ubeloom-market-day-template.png": ("assets/ubeloom-market-day-template.png", "image/png"),
    "/assets/ubeloom-golden-crunch-template.png": ("assets/ubeloom-golden-crunch-template.png", "image/png"),
    "/assets/drive-folder-qr.png": ("assets/drive-folder-qr.png", "image/png"),
}
PAIR_PATH = re.compile(r"/api/pair/([A-Za-z0-9_-]{22})(?:/(qr\.svg|photo/([0-2])))?")
PHONE_PATH = re.compile(r"/p/([A-Za-z0-9_-]{22})(?:/(photos|photo/([0-2])))?")
LOCAL_CSP = "default-src 'self'; img-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'"
DRIVE_CSP = (
    LOCAL_CSP
    + "; script-src 'self' https://accounts.google.com/gsi/client https://apis.google.com https://www.gstatic.com"
    + "; style-src 'self' 'unsafe-inline'"
    + "; connect-src 'self' https://accounts.google.com/gsi/ https://www.googleapis.com"
    + "; frame-src https://accounts.google.com https://docs.google.com https://drive.google.com"
)


def lan_ipv4(value):
    try:
        address = ipaddress.IPv4Address(value)
    except ipaddress.AddressValueError:
        raise argparse.ArgumentTypeError("enter a private IPv4 address from your Wi-Fi adapter") from None
    if not any(address in network for network in PRIVATE_NETWORKS):
        raise argparse.ArgumentTypeError("enter a private IPv4 address from your Wi-Fi adapter")
    return str(address)


def detect_lan_ip():
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
            probe.connect(("192.0.2.1", 80))
            return lan_ipv4(probe.getsockname()[0])
    except (OSError, argparse.ArgumentTypeError):
        return None


def phone_network(override):
    if override:
        return override, None
    if "microsoft" in platform.release().lower():
        try:
            mode = subprocess.check_output(["wslinfo", "--networking-mode"], text=True, stderr=subprocess.DEVNULL, timeout=2).strip()
        except (OSError, subprocess.SubprocessError):
            mode = None
        if mode != "mirrored":
            return None, WSL_NAT
    address = detect_lan_ip()
    return address, None if address else NO_LAN


def make_qr(url):
    from qrcodegen import QrCode

    qr = QrCode.encode_text(url, QrCode.Ecc.MEDIUM)
    size = qr.get_size()
    squares = "".join(
        f"M{column + 4},{row + 4}h1v1h-1z"
        for row in range(size)
        for column in range(size)
        if qr.get_module(column, row)
    )
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size + 8} {size + 8}" shape-rendering="crispEdges">'
        f'<rect width="100%" height="100%" fill="white"/><path d="{squares}"/></svg>'
    ).encode()


@dataclass
class Pairing:
    token: str
    qr: bytes
    deadline: float
    photos: list = field(default_factory=list)


class BoothServer(ThreadingHTTPServer):
    def __init__(self, port, lan_ip, lan_error=NO_LAN):
        suffix = f":{port}" if port != 80 else ""
        self.lan_host = f"{lan_ip}{suffix}" if lan_ip else None
        self.local_hosts = {f"localhost{suffix}", f"127.0.0.1{suffix}"}
        self.lan_error = lan_error
        self.drive_config = {
            "clientId": os.getenv("UBELOOM_DRIVE_CLIENT_ID", "").strip(),
            "apiKey": os.getenv("UBELOOM_DRIVE_API_KEY", "").strip(),
            "projectNumber": os.getenv("UBELOOM_DRIVE_PROJECT_NUMBER", "").strip(),
        }
        self.lock = Lock()
        self.pairing = None
        super().__init__(("0.0.0.0" if lan_ip else "127.0.0.1", port), BoothHandler)

    def active_pairing(self):
        if self.pairing and self.pairing.deadline <= monotonic():
            self.pairing = None
        return self.pairing

    def service_actions(self):
        with self.lock:
            self.active_pairing()


class BoothHandler(BaseHTTPRequestHandler):
    timeout = 15

    def log_message(self, *args):
        pass

    def respond(self, status, body=b"", content_type="text/plain", allow_drive=False):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy", DRIVE_CSP if allow_drive else LOCAL_CSP)
        if allow_drive:
            self.send_header("Cross-Origin-Opener-Policy", "same-origin-allow-popups")
        self.end_headers()
        if body:
            self.wfile.write(body)

    def json(self, status, **fields):
        self.respond(status, json.dumps(fields).encode(), "application/json")

    def static(self, file):
        filename, content_type = file
        allow_drive = filename == "index.html" and all(self.server.drive_config.values())
        self.respond(200, (ROOT / filename).read_bytes(), content_type, allow_drive)

    def route(self):
        host = self.headers.get("Host")
        local = self.client_address[0] == "127.0.0.1" and host in self.server.local_hosts
        if not local and (not host or host != self.server.lan_host):
            return self.respond(403)
        if self.command != "GET" and self.headers.get("Origin") != f"http://{host}":
            return self.respond(403)

        if self.command == "GET":
            if self.path in SHARED_FILES:
                return self.static(SHARED_FILES[self.path])
            if local and self.path in BOOTH_FILES:
                return self.static(BOOTH_FILES[self.path])
            if local and self.path == "/api/drive-config":
                config = self.server.drive_config
                return self.json(200, **(config if all(config.values()) else {}))
            if self.path == "/phone.js":
                return self.static(("phone.js", "text/javascript"))

        if self.path == "/api/pair" and local and self.command == "POST":
            return self.create_pairing()
        laptop_path = PAIR_PATH.fullmatch(self.path) if local else None
        if laptop_path:
            return self.laptop_request(*laptop_path.groups())
        phone_path = PHONE_PATH.fullmatch(self.path)
        if phone_path:
            return self.phone_request(*phone_path.groups())
        return self.respond(404)

    do_GET = do_POST = do_DELETE = route

    def create_pairing(self):
        if not self.server.lan_host:
            return self.json(503, error=self.server.lan_error)
        token = secrets.token_urlsafe(16)
        url = f"http://{self.server.lan_host}/p/{token}"
        try:
            qr = make_qr(url)
        except ModuleNotFoundError:
            return self.json(503, error="QR support is missing. Install requirements.txt and restart the booth server.")
        with self.server.lock:
            self.server.pairing = Pairing(token, qr, monotonic() + TTL)
        return self.json(201, token=token, url=url)

    def session(self, token):
        pairing = self.server.active_pairing()
        return pairing if pairing and secrets.compare_digest(pairing.token, token) else None

    def laptop_request(self, token, resource, index):
        with self.server.lock:
            pairing = self.session(token)
            if not pairing:
                status, result = 410, None
            elif self.command == "DELETE" and not resource:
                self.server.pairing = None
                status, result = 204, None
            elif self.command != "GET":
                status, result = 404, None
            elif not resource:
                status, result = 200, (json.dumps({"count": len(pairing.photos)}).encode(), "application/json")
            elif resource == "qr.svg":
                status, result = 200, (pairing.qr, "image/svg+xml")
            elif int(index) < len(pairing.photos):
                status, result = 200, (pairing.photos[int(index)], "image/jpeg")
            else:
                status, result = 404, None
        return self.respond(status, *(result or ()))

    def phone_request(self, token, resource, index):
        with self.server.lock:
            pairing = self.session(token)
            count = len(pairing.photos) if pairing else None
        if count is None:
            return self.respond(410, b"This pairing ended. Scan a new QR code at the booth.")
        if self.command == "GET" and not resource:
            return self.static(("phone.html", "text/html"))
        if self.command == "GET" and resource == "photos":
            return self.json(200, count=count)
        if self.command != "POST" or index is None:
            return self.respond(404)
        if int(index) != count:
            return self.json(409, count=count)
        length = self.headers.get("Content-Length", "")
        if not re.fullmatch(r"[0-9]{1,7}", length) or not 4 <= int(length) <= MAX_PHOTO_BYTES:
            return self.respond(413)
        if self.headers.get("Content-Type") != "image/jpeg" or self.headers.get("Transfer-Encoding"):
            return self.respond(415)
        try:
            photo = self.rfile.read(int(length))
        except socket.timeout:
            return self.respond(408)
        if len(photo) != int(length) or not (photo.startswith(b"\xff\xd8\xff") and photo.endswith(b"\xff\xd9")):
            return self.respond(415)

        with self.server.lock:
            pairing = self.session(token)
            if not pairing:
                status, count = 410, None
            elif int(index) != len(pairing.photos):
                status, count = 409, len(pairing.photos)
            else:
                pairing.photos.append(photo)
                status, count = 201, len(pairing.photos)
        return self.json(status, count=count)


def main():
    parser = argparse.ArgumentParser(description="Run the Ubeloom booth and its Wi-Fi phone camera.")
    parser.add_argument("--lan-ip", type=lan_ipv4, help="override the detected Wi-Fi IPv4 address")
    parser.add_argument("--port", type=int, default=8000, help="HTTP port (default: 8000)")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("--port must be between 1 and 65535")
    lan_ip, lan_error = phone_network(args.lan_ip)
    try:
        server = BoothServer(args.port, lan_ip, lan_error)
    except OSError as error:
        parser.exit(1, f"Could not start the booth server: {error}\n")
    with server:
        print(f"Open the booth at http://localhost:{args.port}", flush=True)
        if lan_ip:
            print(f"Phone Wi-Fi address: {lan_ip} (use --lan-ip if this is not your Wi-Fi adapter).", flush=True)
        else:
            print(f"{lan_error} Webcam and imports still work.", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
