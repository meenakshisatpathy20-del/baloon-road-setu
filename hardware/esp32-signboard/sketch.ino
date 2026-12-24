/*
 * RoadSetu smart signboard node (ESP32).
 *
 * Turns a fixed roadside speed board into a live one: every few seconds the node asks the RoadSetu server
 * what is true now at its kilometre and shows the safe speed for cars and trucks, the same number the
 * driver hears in the cab. Each poll also reports the frame being shown, so the control room can see a
 * board that is offline or stuck on an old frame.
 *
 * Hardware: ESP32 DevKit, SSD1306 128x64 OLED (I2C: SDA 21, SCL 22), one WS2812 RGB LED (GPIO 4) for the
 * board colour. In the field: a larger LED matrix, a 4G modem and a solar panel; the protocol is the same.
 * Runs as-is in the Wokwi ESP32 simulator (diagram.json), which provides the "Wokwi-GUEST" Wi-Fi.
 *
 * Reply of GET /api/board?format=txt, one line:  STATE|car|truck|TEXT|RRGGBB|pollSeconds|frameId
 *   e.g.  DANGER|20|20|STOPPED VEHICLE 0.8 KM|ff4d3d|2|9c1e44ab
 *
 * Libraries: Adafruit SSD1306, Adafruit GFX, Adafruit NeoPixel (Arduino Library Manager).
 */
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_NeoPixel.h>

// ---- Settings for this pole ----
const char* WIFI_SSID = "Wokwi-GUEST";
const char* WIFI_PASS = "";
const char* SERVER    = "https://YOUR-ROADSETU-SERVER";  // the hosted RoadSetu URL, no trailing slash
const char* WORLD     = "public";
const int   KM        = 140;          // this board's kilometre
const char* DIR       = "down";       // carriageway: "up" or "down"
const char* NODE_ID   = "esp32-km140";
const unsigned long STALE_MS = 30000; // no fresh reply for 30 s: blank the numbers, never show an old speed

Adafruit_SSD1306 oled(128, 64, &Wire, -1);
Adafruit_NeoPixel led(1, 4, NEO_GRB + NEO_KHZ800);

String shownFrame = "";
unsigned long lastOk = 0;
unsigned long pollMs = 3000;

struct Frame { String state; int car; int truck; String text; uint32_t color; int pollS; String id; };

bool parseFrame(const String& line, Frame& f) {
  String p[7];
  int start = 0;
  for (int i = 0; i < 7; i++) {
    int bar = line.indexOf('|', start);
    if (bar < 0 && i < 6) return false;
    p[i] = (bar < 0) ? line.substring(start) : line.substring(start, bar);
    start = bar + 1;
  }
  p[6].trim();
  f.state = p[0];
  f.car = p[1].toInt();
  f.truck = p[2].toInt();
  f.text = p[3];
  f.color = (uint32_t)strtoul(p[4].c_str(), nullptr, 16);
  f.pollS = max(1, (int)p[5].toInt());
  f.id = p[6];
  return f.state.length() > 0;
}

void setColour(uint32_t rgb) {
  led.setPixelColor(0, led.Color((rgb >> 16) & 0xff, (rgb >> 8) & 0xff, rgb & 0xff));
  led.show();
}

void draw(const Frame& f) {
  oled.clearDisplay();
  oled.setTextColor(SSD1306_WHITE);
  oled.setTextSize(1);
  oled.setCursor(0, 0);
  oled.print("km "); oled.print(KM); oled.print(" "); oled.print(f.state);
  if (f.state != "HOLD") {
    oled.setTextSize(3);
    oled.setCursor(0, 14);  oled.print(f.car);
    oled.setCursor(68, 14); oled.print(f.truck);
    oled.setTextSize(1);
    oled.setCursor(0, 40);  oled.print("CAR");
    oled.setCursor(68, 40); oled.print("TRUCK");
  } else {
    oled.setTextSize(2);
    oled.setCursor(0, 18); oled.print("HOLD");
  }
  oled.setTextSize(1);
  oled.setCursor(0, 54);
  oled.print(f.text.substring(0, 21));
  oled.display();
  setColour(f.color);
}

void drawCare(const char* why) {
  oled.clearDisplay();
  oled.setTextColor(SSD1306_WHITE);
  oled.setTextSize(2);
  oled.setCursor(0, 8);  oled.print("DRIVE");
  oled.setCursor(0, 28); oled.print("WITH CARE");
  oled.setTextSize(1);
  oled.setCursor(0, 54); oled.print(why);
  oled.display();
  setColour(0xffc21a);
}

void setup() {
  Serial.begin(115200);
  Wire.begin(21, 22);
  oled.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  led.begin();
  drawCare("connecting...");
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  while (WiFi.status() != WL_CONNECTED) { delay(250); Serial.print("."); }
  Serial.println("\nWi-Fi up");
}

void loop() {
  if (WiFi.status() == WL_CONNECTED) {
    WiFiClientSecure tls;
    tls.setInsecure();  // prototype only: pin the server's root certificate before any road deployment
    HTTPClient http;
    String url = String(SERVER) + "/api/board?format=txt&hw=esp32&world=" + WORLD + "&km=" + KM + "&dir=" + DIR +
                 "&node=" + NODE_ID + "&shown=" + shownFrame + "&rssi=" + WiFi.RSSI() + "&up=" + (millis() / 1000);
    http.setTimeout(4000);
    if (http.begin(tls, url)) {
      int code = http.GET();
      if (code == 200) {
        Frame f;
        String body = http.getString();
        Serial.println(body);
        if (parseFrame(body, f)) {
          draw(f);
          shownFrame = f.id;
          lastOk = millis();
          pollMs = (unsigned long)f.pollS * 1000UL;
        }
      } else {
        Serial.printf("HTTP %d\n", code);
      }
      http.end();
    }
  }
  if (millis() - lastOk > STALE_MS) { drawCare("no fresh data"); shownFrame = ""; }
  delay(pollMs);
}
