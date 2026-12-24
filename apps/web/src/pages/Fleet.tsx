import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { get, post, worldFromUrl } from "../api";
import { useWorld } from "../hooks";
import { Header } from "../components/Header";

interface Account {
  fleetId: string;
  name: string;
  apiKey: string;
  credits: number;
  used: number;
  ledger: { at: number; type: string; delta: number; note: string }[];
  orders: { orderId: string; rupees: number; lookups: number; status: string; utr?: string }[];
  packs?: { rupees: number; lookups: number }[];
}
interface Order { orderId: string; rupees: number; lookups: number; status: string; upi: string; utr?: string }

const KEY = "roadsetu.fleetKey";
const PACKS = [{ rupees: 10, lookups: 100 }, { rupees: 50, lookups: 600 }, { rupees: 100, lookups: 1300 }];

function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: React.ReactNode }) {
  return (
    <div className="card" style={{ padding: 16, borderLeft: `5px solid ${done ? "#15803d" : "var(--navy)"}` }} data-step={n}>
      <h3 style={{ margin: "0 0 8px", color: "var(--navy)" }}>
        <span className="step-n" style={{ background: done ? "#15803d" : "var(--navy)" }}>{done ? "✓" : n}</span> {title}
      </h3>
      {children}
    </div>
  );
}

/**
 * Pay-per-use access to the live safe speed, for fleet operators (transporters, school-van operators, bus companies).
 * Their tracker asks the speed for each vehicle's km; each answer costs 10 paise, paid in advance over UPI. Sandbox.
 */
export function Fleet() {
  const world = worldFromUrl();
  const { state } = useWorld(world);
  const [acct, setAcct] = useState<Account | null>(null);
  const [name, setName] = useState("Shamli Roadways");
  const [order, setOrder] = useState<Order | null>(null);
  const [qr, setQr] = useState("");
  const [pay, setPay] = useState<any>(null);
  const [answer, setAnswer] = useState<{ code: number; body: any } | null>(null);
  const [vehicle, setVehicle] = useState("UP12 AT 4471");
  const [busy, setBusy] = useState(false);
  const corridor = state?.corridor;
  const [km, setKm] = useState<number | null>(null);
  useEffect(() => {
    if (km === null && state) {
      const rank: Record<string, number> = { hold: 4, danger: 3, slow: 2, clear: 1, nodata: 0 };
      const worst = [...state.snapshot.signals].sort((a, b) => rank[b.state] - rank[a.state])[0];
      setKm(Math.round(worst.kmStart));
    }
  }, [state, km]);

  const refresh = (k = acct?.apiKey ?? localStorage.getItem(KEY)) => k && get<Account>(`/api/fleet/account?key=${k}`).then(setAcct).catch(() => localStorage.removeItem(KEY));
  useEffect(() => { refresh(); }, []);
  useEffect(() => {
    if (order) QRCode.toDataURL(order.upi, { margin: 1, width: 220 }).then(setQr);
  }, [order?.orderId]);

  const signup = async () => {
    const a = await post<Account>("/api/fleet/signup", { name });
    localStorage.setItem(KEY, a.apiKey);
    setAcct(a);
    setOrder(null); setPay(null); setAnswer(null);
  };
  const lookup = async () => {
    if (!acct || km === null) return;
    setBusy(true);
    const q = new URLSearchParams({ key: acct.apiKey, world, km: String(km), dir: "down", kind: "truck", vehicle });
    const r = await fetch(`/api/fleet/speed?${q}`);
    setAnswer({ code: r.status, body: await r.json() });
    await refresh();
    setBusy(false);
  };
  const buy = async (rupees: number) => {
    setPay(null);
    setOrder(await post<Order>("/api/fleet/order", { key: acct!.apiKey, rupees }));
  };
  const settle = async (outcome: "success" | "failure") => {
    setBusy(true);
    const r = await post("/api/fleet/pay", { orderId: order!.orderId, outcome });
    setPay(r);
    setOrder({ ...order!, ...r.order });
    await refresh();
    setBusy(false);
  };

  const paid = order?.status === "paid";
  return (
    <>
      <Header right={<span className="pill">Fleet API · pay per use over UPI</span>} />
      <div className="section">
        <p className="eyebrow">Smart payments</p>
        <h2 style={{ color: "var(--navy)", marginTop: 0 }}>Fleets pay 10 paise for each live safe speed</h2>
        <p className="note" style={{ maxWidth: 840 }}>
          A transporter's tracker already knows where each truck is. It asks RoadSetu for the safe speed at that kilometre and warns its own driver.
          Drivers stay free; fleets pay per answer, in advance, over UPI. Each answer takes one lookup from the balance; an empty balance answers{" "}
          <code>402 Payment Required</code>.
        </p>
        <div className="note" style={{ background: "#fff8e1", border: "1px solid #f2d27a", borderRadius: 10, padding: "8px 12px", maxWidth: 840 }}>
          <b>Sandbox, no money moves.</b> The UPI link is a real <code>upi://pay</code> link, but its payee is <code>roadsetu.sandbox@nopay</code>, which no
          bank knows, so no UPI app can pay it. Our server plays the payment gateway: it signs the callback, and the webhook checks the signature.
        </div>

        <div className="fleet-steps">
          <Step n={1} title="Create a fleet account" done={!!acct}>
            {acct ? (
              <p className="note" style={{ margin: 0 }}>
                <b>{acct.name}</b> · API key <code data-key>{acct.apiKey.slice(0, 14)}…</code>{" "}
                <button className="btn small ghost" onClick={() => { localStorage.removeItem(KEY); setAcct(null); }}>New account</button>
              </p>
            ) : (
              <div className="chips">
                <input value={name} onChange={(e) => setName(e.target.value)} style={{ padding: 8, borderRadius: 8, border: "1px solid var(--line)", minWidth: 220 }} />
                <button className="btn" onClick={signup} data-act="signup">Get an API key</button>
              </div>
            )}
          </Step>

          {acct && (
            <Step n={2} title="Ask the safe speed for a truck" done={acct.used > 0}>
              <div className="chips">
                <input value={vehicle} onChange={(e) => setVehicle(e.target.value)} style={{ padding: 8, borderRadius: 8, border: "1px solid var(--line)", width: 130 }} />
                <label>km <input type="number" value={km ?? ""} min={corridor?.kmStart} max={corridor?.kmEnd} onChange={(e) => setKm(Number(e.target.value))} style={{ width: 70, padding: 8, borderRadius: 8, border: "1px solid var(--line)" }} /></label>
                <button className="btn" onClick={lookup} disabled={busy} data-act="lookup">GET /api/fleet/speed</button>
              </div>
              {answer && (
                <div className={`fleet-answer ${answer.code === 200 ? "ok" : "no"}`} data-code={answer.code}>
                  <b>{answer.code === 200 ? `200 OK · ${answer.body.maxKmh} km/h for ${vehicle}` : `${answer.code} ${answer.code === 402 ? "Payment Required" : "Error"}`}</b>
                  <div>{answer.code === 200 ? `${answer.body.why ?? answer.body.state} · ${answer.body.creditsLeft} lookups left` : answer.body.error}</div>
                </div>
              )}
            </Step>
          )}

          {acct && (
            <Step n={3} title="Top up over UPI" done={paid}>
              <div className="chips">
                {PACKS.map((p) => (
                  <button key={p.rupees} className={`btn ${order?.rupees === p.rupees ? "" : "ghost"}`} onClick={() => buy(p.rupees)} data-pack={p.rupees}>
                    ₹{p.rupees} · {p.lookups} lookups
                  </button>
                ))}
              </div>
              {order && (
                <div className="upi-box">
                  {qr && <img src={qr} alt="UPI QR code (sandbox)" width={180} height={180} />}
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <div className="note" style={{ margin: 0 }}>Order <code>{order.orderId}</code> · <b>₹{order.rupees}</b> · status <b data-status>{order.status}</b></div>
                    <code style={{ display: "block", fontSize: 11, wordBreak: "break-all", background: "var(--frost)", padding: 8, borderRadius: 8, margin: "8px 0" }}>{order.upi}</code>
                    {order.status === "pending" ? (
                      <div className="chips">
                        <button className="btn" disabled={busy} onClick={() => settle("success")} data-act="approve">✓ Approve in UPI app (simulated)</button>
                        <button className="btn ghost" disabled={busy} onClick={() => settle("failure")}>✗ Decline</button>
                      </div>
                    ) : (
                      pay && (
                        <div className="note" style={{ margin: 0 }} data-paid>
                          Gateway callback · signature <code>{pay.signature}</code> <b style={{ color: "#15803d" }}>verified ✓</b>
                          {order.status === "paid" ? <> · UTR <code>{order.utr}</code> · <b>+{order.lookups} lookups</b></> : <> · payment declined, nothing added</>}
                        </div>
                      )
                    )}
                  </div>
                </div>
              )}
            </Step>
          )}
        </div>

        {acct && (
          <div className="card" style={{ padding: 16, marginTop: 16 }}>
            <div className="chips" style={{ justifyContent: "space-between" }}>
              <h3 style={{ margin: 0, color: "var(--navy)" }}>Balance</h3>
              <span className="fleet-balance" data-credits={acct.credits}>{acct.credits} lookups · ₹{(acct.credits / 10).toFixed(2)}</span>
            </div>
            <table className="fleet-ledger">
              <tbody>
                {acct.ledger.slice(0, 8).map((l, i) => (
                  <tr key={i}>
                    <td>{new Date(l.at).toLocaleTimeString()}</td>
                    <td>{l.type === "topup" ? "💳 top-up" : l.type === "lookup" ? "📍 lookup" : "⛔ refused"}</td>
                    <td>{l.note}</td>
                    <td style={{ textAlign: "right", color: l.delta > 0 ? "#15803d" : l.delta < 0 ? "#b42318" : "#667085" }}>{l.delta > 0 ? "+" : ""}{l.delta}</td>
                  </tr>
                ))}
                {!acct.ledger.length && <tr><td className="note">No activity yet.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
