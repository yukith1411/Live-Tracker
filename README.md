# LIFESAVER — Zero-Hardware Crash Triage & Trauma Routing

> **IIT Madras CoERS Road Safety Hackathon 2027 — Card 02 (Proof of Concept)**
> 100% Software / Zero-Hardware Emergency Triage & Trauma-Capable Routing Layer

---

## 1. Theme and Problem
**Theme:** Post-crash emergency response and trauma care coordination.

After a road crash, emergency alerts often lack injury-severity context and default to sending ambulances to the **nearest facility** rather than a **trauma-capable hospital**. Routing a critical victim to a basic clinic forces secondary transfers, widens the **Golden Hour** gap, and increases preventable mortality.

---

## 2. Solution Overview
**LIFESAVER** is a zero-hardware, software-only web triage and trauma-routing platform built for drivers, two-wheeler riders, passengers, bystanders, and emergency dispatch responders (108 ecosystem).

It requires **no vehicle sensors, wiring, or hardware retrofits**. Using a single web interface (`index.html`) backed by FastAPI + SQLite (`server.py`), LIFESAVER captures location with accuracy diagnostics, classifies crash severity, filters out basic clinics for critical incidents, and routes responders to the nearest capable trauma center.

---

## 3. How It Works
- **Intake & Location Accuracy Layer (`index.html`, `js/`):**
  - Captures location via GPS (`watchPosition`), manual map pin, or search.
  - Displays `coords.accuracy` tiers, uncertainty circle, lock checks, and a manual refresh option to handle browser/non-GNSS drift.
- **Triage & Capability Gating (`server.py`):**
  - `POST /report` accepts crash parameters (coordinates, speed, passenger count, rollover flag, accuracy) and classifies severity into **Minor**, **Moderate**, or **Critical**.
  - **Critical** cases automatically skip `basic_clinic` entries and select only `trauma_center` facilities.
- **Routing & Fallback:**
  - Uses MapLibre GL JS with Overpass/Nominatim hospital lookup and OSRM travel-time routing, with an automatic **Haversine distance fallback** when external routing services time out or are unreachable.
- **Responder Queue & Dispatch:**
  - `GET /incidents` feeds active logged crashes, severity badges, matched hospital, distance, and 108 emergency call integration.

---

## 4. Setup and Run

### Prerequisites
- Python 3.9+
- Modern web browser

### Installation & Launch
1. **Install dependencies:**
   ```bash
   pip install fastapi uvicorn pydantic
   