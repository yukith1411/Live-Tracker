"""
LIFESAVER — Local Web Server + SQLite Database Logger

Serves the static website on http://127.0.0.1:8080 and stores:
1. request_logs      — every HTTP request, client IP, method, path, user-agent, timestamp
2. emergency_events  — user location, emergency type, hospital scans, selections, and dispatches

Usage:
    python server.py
"""

import json
import os
import sqlite3
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

HOST = "127.0.0.1"
PORT = 8080
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "data", "lifesaver.db")


def init_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS request_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ip_address TEXT NOT NULL,
                method TEXT NOT NULL,
                path TEXT NOT NULL,
                user_agent TEXT,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS emergency_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ip_address TEXT NOT NULL,
                event_type TEXT NOT NULL,
                emergency_type TEXT,
                lat REAL,
                lng REAL,
                accuracy_m REAL,
                search_range_km INTEGER,
                hospital_name TEXT,
                hospital_distance_km REAL,
                route_distance_km REAL,
                route_eta_min INTEGER,
                payload_json TEXT,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.commit()


def utc_now_iso():
    return datetime.now(timezone.utc).isoformat()


class LifesaverHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def get_client_ip(self):
        forwarded = self.headers.get("X-Forwarded-For")
        if forwarded:
            return forwarded.split(",")[0].strip()
        return self.client_address[0] if self.client_address else "unknown"

    def log_http_request(self):
        try:
            with sqlite3.connect(DB_PATH) as conn:
                conn.execute(
                    """
                    INSERT INTO request_logs (ip_address, method, path, user_agent, created_at)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (
                        self.get_client_ip(),
                        self.command,
                        self.path,
                        self.headers.get("User-Agent", ""),
                        utc_now_iso(),
                    ),
                )
                conn.commit()
        except Exception as exc:
            print(f"[DB WARN] Failed to log request: {exc}")

    def send_json(self, status_code, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urlparse(self.path)
        self.log_http_request()

        if parsed.path == "/api/logs":
            try:
                with sqlite3.connect(DB_PATH) as conn:
                    conn.row_factory = sqlite3.Row
                    requests = [
                        dict(r)
                        for r in conn.execute(
                            "SELECT * FROM request_logs ORDER BY id DESC LIMIT 50"
                        ).fetchall()
                    ]
                    events = [
                        dict(r)
                        for r in conn.execute(
                            "SELECT * FROM emergency_events ORDER BY id DESC LIMIT 50"
                        ).fetchall()
                    ]
                self.send_json(200, {"request_logs": requests, "emergency_events": events})
            except Exception as exc:
                self.send_json(500, {"error": str(exc)})
            return

        super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        self.log_http_request()

        if parsed.path != "/api/log":
            self.send_json(404, {"error": "Not found"})
            return

        try:
            content_len = int(self.headers.get("Content-Length", 0))
            raw_body = self.rfile.read(content_len) if content_len > 0 else b"{}"
            data = json.loads(raw_body.decode("utf-8"))
        except Exception:
            self.send_json(400, {"error": "Invalid JSON body"})
            return

        try:
            with sqlite3.connect(DB_PATH) as conn:
                conn.execute(
                    """
                    INSERT INTO emergency_events (
                        ip_address, event_type, emergency_type, lat, lng,
                        accuracy_m, search_range_km, hospital_name,
                        hospital_distance_km, route_distance_km, route_eta_min,
                        payload_json, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        self.get_client_ip(),
                        str(data.get("eventType", "unknown")),
                        data.get("emergencyType"),
                        data.get("lat"),
                        data.get("lng"),
                        data.get("accuracyM"),
                        data.get("searchRangeKm"),
                        data.get("hospitalName"),
                        data.get("hospitalDistanceKm"),
                        data.get("routeDistanceKm"),
                        data.get("routeEtaMin"),
                        json.dumps(data),
                        utc_now_iso(),
                    ),
                )
                conn.commit()
            self.send_json(201, {"status": "saved"})
        except Exception as exc:
            self.send_json(500, {"error": str(exc)})


if __name__ == "__main__":
    init_db()
    server = ThreadingHTTPServer((HOST, PORT), LifesaverHandler)
    print(f"LIFESAVER server running at http://{HOST}:{PORT}/")
    print(f"SQLite database: {DB_PATH}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server...")
        server.server_close()
