# Smart Kos Quiet Hours Monitor (Web Dashboard)

A privacy-first IoT noise monitoring dashboard for boarding houses (*kos*) built with **Vite, React, TypeScript, Tailwind CSS**, and **MQTT.js**.

## Core Engineering Principles

- **Privacy-First Edge Processing:** Raw audio is never recorded, stored, or streamed. All sound sampling and decibel calculations run locally on the **DOIT ESP32 DevKit V1 + INMP441 I2S MEMS Microphone** (`DB_OFFSET = 100.0`); only numeric dB summaries and breach metadata are published.
- **Anti-False-Positive Noise Filtering:** Brief transient noises (coughs, claps, door clicks) are ignored. An alert only triggers when noise stays at or above `60.0 dB` for **3+ continuous seconds** (with a 10-second cooldown).
- **Fault-Tolerant Offline Buffering:** During Wi-Fi or broker drops, the ESP32 queues readings in a circular RAM buffer with original timestamps and flushes them on reconnect (`"buffered": true`). Buffered samples merge chronologically into the timeline and display distinct `Buffered / Synced` indicators.
- **Dynamic Circadian Theme:** Automatically switches between **Morning Light** (`06:00–17:59`) and **Night Dark** (`18:00–05:59`) according to the local clock, with manual `Auto` / `Morning` / `Night` controls in the header.

## MQTT Broker & Topic Contract

- **Broker:** `broker.emqx.io`
  - **Local Dev (HTTP):** `ws://broker.emqx.io:8083/mqtt`
  - **Production (HTTPS):** `wss://broker.emqx.io:8084/mqtt` (auto-selected via `window.location.protocol`, overridable with `VITE_MQTT_URL`)
- **Subscription:** `smartkos/kos_kamar_01/#`
  - `smartkos/kos_kamar_01/status` (Retained + LWT): `{"online": true, "ip": "192.168.x.x"}` / `{"online": false}`
  - `smartkos/kos_kamar_01/telemetry` (2s interval): `{"ts", "db_avg", "db_peak", "quiet_hours", "buffered"}`
  - `smartkos/kos_kamar_01/alert` (Sustained breach): `{"ts", "db_avg", "db_peak", "duration_s", "threshold_db", "buffered"}`
  - `smartkos/kos_kamar_01/config` (Extensible bidirectional config): `{"threshold_db", "min_duration_s", "cooldown_s", "quiet_hours_start", "quiet_hours_end"}`

## Scripts

```powershell
npm install
npm run dev      # Start local Vite dev server
npm test         # Run Vitest unit & integration tests
npm run lint     # Run oxlint
npm run build    # Typecheck (tsc -b) and build production bundle
```
