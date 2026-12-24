"""
Fog-onset forecaster: will dense fog (visibility under 200 m) start within the next 3 hours?

Data: hourly airport weather (METAR) for Delhi (VIDP), Lucknow (VILK) and Agra (VIAG), 15 Nov to
15 Feb, winters 2019-20 to 2025-26, from the Iowa Environmental Mesonet ASOS archive.
Download:  python ml/train_fog.py --download   (writes ml/data/*.csv)
Train:     python ml/train_fog.py              (writes ml/fog-model.json and prints the evaluation)

Only moments that are not already in dense fog are used: the question is the warning before it starts.
Train: winters 2019-20 to 2023-24. Test (never seen in training): winters 2024-25 and 2025-26.
The model is a logistic regression, small enough to read and to run inside the server with no library.
"""
import json, math, os, sys, urllib.request
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import roc_auc_score, precision_score, recall_score

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "data")
STATIONS = ["VIDP", "VILK", "VIAG"]
YEARS = range(2019, 2026)
DENSE_M = 200
HORIZON_H = 3
TEST_FROM = 2024  # winter starting Nov 2024 and later

def download():
    os.makedirs(DATA, exist_ok=True)
    for st in STATIONS:
        for y in YEARS:
            url = ("https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?"
                   f"station={st}&data=vsby&data=tmpf&data=dwpf&data=sknt&data=relh"
                   f"&year1={y}&month1=11&day1=15&year2={y+1}&month2=2&day2=15"
                   "&tz=Asia/Kolkata&format=onlycomma&latlon=no&missing=M&report_type=3&report_type=4")
            req = urllib.request.Request(url, headers={"User-Agent": "RoadSetu-prototype/0.1"})
            with urllib.request.urlopen(req, timeout=120) as r, open(os.path.join(DATA, f"{st}-{y}.csv"), "wb") as f:
                f.write(r.read())
            print("downloaded", st, y)

FEATURES = ["spread", "rh", "wind", "logvis", "dspread3", "dlogvis3", "hsin", "hcos"]

def load(path, st, winter):
    df = pd.read_csv(path, na_values=["M", "T"])
    if df.empty or "vsby" not in df: return None
    df["valid"] = pd.to_datetime(df["valid"])
    df = df.set_index("valid").sort_index()
    h = df[["vsby", "tmpf", "dwpf", "sknt", "relh"]].resample("1h").last().interpolate(limit=2)
    out = pd.DataFrame(index=h.index)
    out["vis_m"] = (h["vsby"] * 1609.34).clip(upper=10000)
    out["spread"] = (h["tmpf"] - h["dwpf"]) * 5 / 9
    out["rh"] = h["relh"]
    out["wind"] = h["sknt"]
    out["logvis"] = np.log10(out["vis_m"].clip(lower=10))
    out["dspread3"] = out["spread"] - out["spread"].shift(3)
    out["dlogvis3"] = out["logvis"] - out["logvis"].shift(3)
    hr = out.index.hour + out.index.minute / 60
    out["hsin"] = np.sin(2 * np.pi * hr / 24)
    out["hcos"] = np.cos(2 * np.pi * hr / 24)
    fut = pd.concat([out["vis_m"].shift(-k) for k in range(1, HORIZON_H + 1)], axis=1).min(axis=1)
    out["y"] = (fut < DENSE_M).astype(int)
    out["station"], out["winter"] = st, winter
    out = out[(out["vis_m"] >= DENSE_M)]  # not already in dense fog: the warning before it starts
    return out.dropna()

def rule(df):
    """The rule the agent used before: visibility under 1 km, or near-saturated calm air at night."""
    night = (df.index.hour >= 18) | (df.index.hour < 9)
    return ((df["vis_m"] < 1000) | (night & (df["spread"] <= 2) & (df["wind"] <= 5))).astype(int)

def main():
    if "--download" in sys.argv: download()
    frames = []
    for st in STATIONS:
        for y in YEARS:
            p = os.path.join(DATA, f"{st}-{y}.csv")
            if os.path.exists(p) and os.path.getsize(p) > 200:
                d = load(p, st, y)
                if d is not None and len(d): frames.append(d)
    df = pd.concat(frames)
    tr, te = df[df["winter"] < TEST_FROM], df[df["winter"] >= TEST_FROM]
    mu, sd = tr[FEATURES].mean(), tr[FEATURES].std().replace(0, 1)
    X = lambda d: ((d[FEATURES] - mu) / sd).values
    m = LogisticRegression(max_iter=2000, class_weight="balanced").fit(X(tr), tr["y"])
    p = m.predict_proba(X(te))[:, 1]
    # Threshold, chosen on the training winters only: the highest probability that still catches
    # 90% of dense-fog onsets. A missed onset costs lives; a false alarm costs trust in the alert.
    r = rule(te)
    rp, rr = precision_score(te["y"], r), recall_score(te["y"], r)
    ptr = m.predict_proba(X(tr))[:, 1]
    thr = 0.05
    for t in np.arange(0.05, 0.96, 0.01):
        if recall_score(tr["y"], (ptr >= t).astype(int)) >= 0.90: thr = float(t)
    yhat = (p >= thr).astype(int)
    ev = {
        "test": "winters 2024-25 and 2025-26 (not used in training)",
        "trainRows": int(len(tr)), "testRows": int(len(te)), "testOnsets": int(te["y"].sum()),
        "auc": round(float(roc_auc_score(te["y"], p)), 3),
        "threshold": round(thr, 2),
        "model": {"precision": round(float(precision_score(te["y"], yhat)), 3), "recall": round(float(recall_score(te["y"], yhat)), 3)},
        "oldRule": {"precision": round(float(rp), 3), "recall": round(float(rr), 3)},
        "alertsPer100Hours": {"model": round(100 * float(yhat.mean()), 1), "oldRule": round(100 * float(r.mean()), 1)},
    }
    model = {
        "name": "fog-onset-3h", "target": f"visibility under {DENSE_M} m within {HORIZON_H} h, from a moment not already in dense fog",
        "data": "Iowa Environmental Mesonet ASOS archive: VIDP, VILK, VIAG, 15 Nov-15 Feb, 2019-20 to 2025-26",
        "features": FEATURES, "mean": [float(mu[f]) for f in FEATURES], "std": [float(sd[f]) for f in FEATURES],
        "coef": [float(c) for c in m.coef_[0]], "intercept": float(m.intercept_[0]), "threshold": ev["threshold"], "evaluation": ev,
    }
    with open(os.path.join(HERE, "fog-model.json"), "w") as f: json.dump(model, f, indent=2)
    print(json.dumps(ev, indent=2))
    for f_, c in sorted(zip(FEATURES, m.coef_[0]), key=lambda x: -abs(x[1])): print(f"{f_:10s} {c:+.3f}")

if __name__ == "__main__":
    main()
