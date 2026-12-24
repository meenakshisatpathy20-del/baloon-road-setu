# ESP32 smart signboard node

Turns a fixed roadside speed sign into a live one. The node polls the RoadSetu server for its kilometre and shows the safe speed for cars and trucks, and the reason, in the board's colour.

| Part | Pin |
|---|---|
| ESP32 DevKit (C v4) | — |
| SSD1306 128×64 OLED (I2C, 0x3C) | SDA → GPIO 21, SCL → GPIO 22, VCC → 3V3 |
| WS2812 RGB LED (board colour) | DIN → GPIO 4, VDD → 5V |

In the field the OLED becomes an LED matrix, Wi-Fi becomes a 4G or NB-IoT modem, and a solar panel powers it; the protocol stays the same.

## Run it in the Wokwi simulator (free, in the browser)

1. Open <https://wokwi.com> → **New project → ESP32**.
2. Paste [`sketch.ino`](sketch.ino) into `sketch.ino`, and [`diagram.json`](diagram.json) into `diagram.json`.
3. In **Library Manager**, add the libraries in [`libraries.txt`](libraries.txt).
4. In `sketch.ino`, set `SERVER` to the hosted site, e.g. `https://roadsetu-baloon.indiasouthcentral.cloudapp.azure.com`, and `KM` / `DIR` for the board's place.
5. Press **▶**. The serial monitor prints each reply; the OLED shows the speeds; the LED takes the board colour. In **Setu Control**, the board appears as **📟 ESP32 · online**.

Wokwi's simulated ESP32 joins the `Wokwi-GUEST` Wi-Fi and reaches the internet. Stop the simulation and, about 15 s later, the control room shows the board **offline**.

## The protocol

```
GET /api/board?world=public&km=140&dir=down&format=txt&hw=esp32&node=esp32-km140&shown=<last frame>&rssi=-61&up=120
→ DANGER|20|20|STOPPED VEHICLE 0.8 KM|ff4d3d|2|9c1e44ab
   state | car | truck | text | RGB | poll s | frame id
```

- `shown` is the frame the board is displaying, so the control room can tell a board stuck on an old frame.
- No fresh reply for 30 s: the numbers go blank and the board shows **DRIVE WITH CARE**. It never keeps an old speed.

## Disclosure

Written for this hackathon and meant for the Wokwi simulator and standard parts. It has not been flashed onto a physical board or installed on a road. TLS certificate checks are off (`setInsecure`) for the prototype; pin the server's root certificate before any road use.
