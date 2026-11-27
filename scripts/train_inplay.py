"""Step 4 of training (your PC):  python scripts/train_inplay.py

Learns how a team's scoring rate changes during a match — by minute, by score state
(leading / level / trailing) and by red cards — from 5-minute slices of every match
with minute-level events (data/inplay.csv). It is a Poisson regression with the team's
pre-match expected goals as the baseline, so each coefficient is a multiplier on that
baseline. Writes docs/model/inplay.json for the live forecast in the browser.
"""
import json
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
MIN_BUCKETS = list(range(0, 90, 15))          # 0-14, 15-29, … 75-89, plus stoppage time
SCORE = [-2, -1, 0, 1, 2]                       # goal difference from the team's view (clipped)
RED = [-1, 0, 1]                                # red-card difference (team minus opponent), clipped


def design(df):
    cols, names = [], []
    mb = np.minimum(df["minute"].to_numpy() // 15, 6)
    for b in range(1, 7):
        cols.append((mb == b).astype(float)); names.append(f"min_{b}")
    sd = np.clip(df["score_diff"].to_numpy(), -2, 2)
    for s in SCORE:
        if s != 0:
            cols.append((sd == s).astype(float)); names.append(f"score_{s}")
    rd = np.clip(df["red_diff"].to_numpy(), -1, 1)
    for r in RED:
        if r != 0:
            cols.append((rd == r).astype(float)); names.append(f"red_{r}")
    cols.append(np.ones(len(df))); names.append("intercept")
    return np.column_stack(cols), names


def fit_poisson(X, y, offset, l2=1.0, iters=50):
    beta = np.zeros(X.shape[1])
    for _ in range(iters):
        eta = X @ beta + offset
        mu = np.exp(eta)
        grad = X.T @ (y - mu) - l2 * beta
        H = (X * mu[:, None]).T @ X + l2 * np.eye(X.shape[1])
        step = np.linalg.solve(H, grad)
        beta += step
        if np.max(np.abs(step)) < 1e-8:
            break
    se = np.sqrt(np.diag(np.linalg.inv(H)))
    return beta, se


def main():
    df = pd.read_csv(ROOT / "data" / "inplay.csv")
    df = df[df["base_lambda"] > 0]
    # ESPN stamps first-half stoppage time as minutes 46+, which overlaps the start of the second half.
    # Those slices are ambiguous, so the 45-59 bucket is learned from minutes 55-59 only.
    df = df[(df["minute"] < 45) | (df["minute"] >= 55)]
    X, names = design(df)
    # Baseline: the team's pre-match expected goals spread evenly over 90 minutes (5-minute slice).
    offset = np.log(df["base_lambda"].to_numpy() * 5 / 90)
    beta, se = fit_poisson(X, df["goals"].to_numpy(float), offset)
    coef = {n: round(float(b), 4) for n, b in zip(names, beta)}
    out = {"slice": 5, "buckets": 15, "coef": coef, "se": {n: round(float(s), 4) for n, s in zip(names, se)},
           "n": int(len(df)), "matches": int(df["id"].nunique())}
    (ROOT / "docs" / "model" / "inplay.json").write_text(json.dumps(out, indent=1))
    for n, b, s in zip(names, beta, se):
        print(f"{n:12s} ×{np.exp(b):.2f}  (±{s:.2f})")
    print(f"Fitted on {out['matches']} matches / {out['n']} slices")


if __name__ == "__main__":
    main()
