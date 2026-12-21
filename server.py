"""
LIFESAVER — Local Web Server + SQLite Database Logger + Triage Routing

Serves the static website on http://127.0.0.1:8080 and stores:
1. request_logs      — every HTTP request, client IP, method, path, user-agent, timestamp
2. emergency_events  — user location, emergency type, hospital scans, selections, dispatches, and triage

Usage:
    python server.py
"""

import json
import math
import os
import sqlite3
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

HOST = "127.0.0.1"
PORT = 8080
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "data", "lifesaver.db")

SEED_HOSPITALS = [
    ("Local First-Aid Clinic", 11.0168, 76.9558, "basic_clinic"),
    ("Coimbatore Medical College Hospital (Trauma)", 10.9964, 76.9708, "trauma_center"),
    ("PSG Hospitals (Emergency & Trauma)", 11.0195, 77.0074, "trauma_center"),
    ("KMCH Trauma Center", 11.0411, 77.0418, "trauma_center"),
]


def haversine_km(lat1, lon1, lat2, lon2):
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.asin(math.sqrt(a)), 2)


def classify_severity(data: dict) -> str:
    speed = int(data.get("speed_kmh") or 0)
    passengers = int(data.get("passengers") or 1)
    rollover = bool(data.get("rollover", False))
    if rollover or speed >= 60 or passengers >= 4:
        return "Critical"
    if speed >= 30:
        return "Moderate"
    return "Minor"


def select_trauma_hospital(lat: float, lon: float, severity: str):
    candidates = (
        [h for h in SEED_HOSPITALS if h[3] == "trauma_center"]
        if severity == "Critical"
        else SEED_HOSPITALS
    )
    best = min(candidates, key=lambda h: haversine_km(lat, lon, h[1], h[2]))
    return best[0], best[3], haversine_km(lat, lon, best[1], best[2])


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

        if parsed.path == "/api/incidents":
            qs = parse_qs(parsed.query)
            limit = min(max(int(qs.get("limit", ["50"])[0]), 1), 200)
            try:
                with sqlite3.connect(DB_PATH) as conn:
                    conn.row_factory = sqlite3.Row
                    rows = [
                        dict(r)
                        for r in conn.execute(
                            "SELECT * FROM emergency_events ORDER BY id DESC LIMIT ?",
                            (limit,),
                        ).fetchall()
                    ]
                self.send_json(200, {"incidents": rows})
            except Exception as exc:
                self.send_json(500, {"error": str(exc)})
            return

        super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        self.log_http_request()

        if parsed.path not in ("/api/log", "/api/triage"):
            self.send_json(404, {"error": "Not found"})
            return

        try:
            content_len = int(self.headers.get("Content-Length", 0))
            raw_body = self.rfile.read(content_len) if content_len > 0 else b"{}"
            data = json.loads(raw_body.decode("utf-8"))
        except Exception:
            self.send_json(400, {"error": "Invalid JSON body"})
            return

        if parsed.path == "/api/triage":
            severity = classify_severity(data)
            lat = data.get("lat")
            lng = data.get("lng")
            if lat is None or lng is None:
                self.send_json(400, {"error": "lat and lng are required"})
                return
            hospital_name, level, dist_km = select_trauma_hospital(float(lat), float(lng), severity)
            accuracy_m = data.get("accuracyM")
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
                            "triage_report",
                            severity,
                            float(lat),
                            float(lng),
                            accuracy_m,
                            data.get("searchRangeKm"),
                            hospital_name,
                            dist_km,
                            data.get("routeDistanceKm"),
                            data.get("routeEtaMin"),
                            json.dumps({**data, "severity": severity, "hospitalLevel": level}),
                            utc_now_iso(),
                        ),
                    )
                    conn.commit()
                self.send_json(
                    201,
                    {
                        "status": "saved",
                        "severity": severity,
                        "routed_hospital": hospital_name,
                        "hospital_level": level,
                        "distance_km": dist_km,
                        "fallback_mode": "haversine",
                        "accuracy_warning": bool(accuracy_m is not None and float(accuracy_m) > 100),
                    },
                )
            except Exception as exc:
                self.send_json(500, {"error": str(exc)})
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
