"""Step 3 of training (your PC):  python scripts/train.py

Trains gradient-boosted trees that predict how many goals a team scores in a match
(Poisson objective), from the features in data/dataset.csv. Two predictions per match
(home team, away team) feed the Dixon-Coles score grid the website already uses.

Validation is strictly chronological: the model is fitted on older seasons and scored
on matches it has never seen. Results are compared with the previous model (team ratings
only) and, where available, with bookmaker odds. Writes:
  docs/model/model.json   trees + calibration used by the browser
  docs/model/report.json  accuracy report shown on the Model page
"""
import json
import math
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
OUT = ROOT / "docs" / "model"
MAXG = 10


def load():
    df = pd.read_csv(DATA / "dataset.csv")
    df["date"] = pd.to_datetime(df["date"], utc=True)
    from_cols = df.columns.get_loc("is_home")
    feats = list(df.columns[from_cols:])
    # Skip each club's first few league games: the ratings have not seen them yet.
    df = df[df["date"] >= df["date"].min() + pd.Timedelta(days=150)].reset_index(drop=True)
    return df, feats


def pair(df):
    """Rows come in (home, away) pairs per match; index them by match id."""
    home = df[df["is_home"] == 1].set_index("id")
    away = df[(df["is_home"] == 0) & (df["neutral"] == 0)].set_index("id")
    neutral = df[df["neutral"] == 1]
    ids = home.index.intersection(away.index)
    return ids, home, away, neutral


def tau(x, y, lh, la, rho):
    if x == 0 and y == 0:
        return 1 - lh * la * rho
    if x == 0 and y == 1:
        return 1 + lh * rho
    if x == 1 and y == 0:
        return 1 + la * rho
    if x == 1 and y == 1:
        return 1 - rho
    return 1.0


def outcome_probs(lh, la, rho):
    k = np.arange(MAXG + 1)
    fact = np.array([math.factorial(i) for i in k], dtype=float)
    ph = np.exp(-lh) * lh ** k / fact
    pa = np.exp(-la) * la ** k / fact
    M = np.outer(ph, pa)
    for x in (0, 1):
        for y in (0, 1):
            M[x, y] *= tau(x, y, lh, la, rho)
    M /= M.sum()
    return np.array([np.tril(M, -1).sum(), np.trace(M), np.triu(M, 1).sum()])


def rps(p, o):
    c1 = p[0] - (o == 0)
    c2 = p[0] + p[1] - (o <= 1)
    return (c1 * c1 + c2 * c2) / 2


def evaluate(lh, la, hg, ag, rho):
    P = np.array([outcome_probs(a, b, rho) for a, b in zip(lh, la)])
    o = np.where(hg > ag, 0, np.where(hg == ag, 1, 2))
    r = np.mean([rps(p, k) for p, k in zip(P, o)])
    ll = -np.mean(np.log(np.clip(P[np.arange(len(o)), o], 1e-9, 1)))
    acc = np.mean(P.argmax(1) == o)
    return {"n": int(len(o)), "rps": float(r), "logLoss": float(ll), "accuracy": float(acc)}, P, o


def fit_rho(lh, la, hg, ag):
    best, best_ll = 0.0, -1e18
    for rho in np.arange(-0.2, 0.11, 0.01):
        ll = 0.0
        for a, b, x, y in zip(lh, la, hg, ag):
            if x <= 1 and y <= 1:
                t = tau(x, y, a, b, rho)
                ll += math.log(max(t, 1e-9))
        if ll > best_ll:
            best, best_ll = float(rho), ll
    return round(best, 2)


def make_model(seed=0):
    return HistGradientBoostingRegressor(
        loss="poisson", learning_rate=0.04, max_iter=600, max_leaf_nodes=15, min_samples_leaf=80,
        l2_regularization=1.0, max_features=0.7, early_stopping=True, validation_fraction=0.12,
        n_iter_no_change=40, random_state=seed)


def weights(d):
    # Brazilian matches count double: the site is built around the Brasileirão.
    return np.where(d["lg"].isin(["bra.1", "bra.2"]), 2.0, 1.0)


def export_trees(model, feats):
    """Flatten sklearn's trees: [feature, threshold, missing_left, left, right, is_leaf, value]."""
    trees = []
    for it in model._predictors:
        nodes = it[0].nodes
        # Leaves carry an infinite threshold, which is not valid JSON: store 0 (unused for leaves).
        trees.append([[int(n["feature_idx"]), float(n["num_threshold"]) if np.isfinite(n["num_threshold"]) else 0.0,
                       int(n["missing_go_to_left"]), int(n["left"]), int(n["right"]), int(n["is_leaf"]), round(float(n["value"]), 6)] for n in nodes])
    return {"base": float(model._baseline_prediction.ravel()[0]) if np.ndim(model._baseline_prediction) else float(model._baseline_prediction),
            "trees": trees, "features": feats}


def main():
    df, feats = load()
    seasons = sorted(df["date"].dt.year.unique())
    test_year, valid_year = seasons[-1], seasons[-2]
    print(f"Rows: {len(df)}  features: {len(feats)}  years: {seasons}")

    report = {"features": len(feats), "rows": int(len(df)), "folds": []}
    priors = {}
    # Walk-forward: for each of the last two years, train on everything before it.
    for year in (valid_year, test_year):
        train = df[df["date"].dt.year < year]
        test = df[df["date"].dt.year == year]
        X, y = train[feats].to_numpy(float), train["goals"].to_numpy(float)
        models = [make_model(s).fit(X, y, sample_weight=weights(train)) for s in range(3)]
        test = test.copy()
        test["pred"] = np.mean([m.predict(test[feats].to_numpy(float)) for m in models], axis=0)
        ids, H, A, _ = pair(test)
        lh, la = H.loc[ids, "pred"].to_numpy(), A.loc[ids, "pred"].to_numpy()
        hg, ag = H.loc[ids, "goals"].to_numpy(), A.loc[ids, "goals"].to_numpy()
        # Previous approach for comparison: team-rating expected goals only.
        bh, ba = H.loc[ids, "rating_lambda"].to_numpy(), A.loc[ids, "rating_lambda"].to_numpy()
        tr_ids, TH, TA, _ = pair(train)
        tr_pred_h = np.mean([m.predict(TH.loc[tr_ids, feats].to_numpy(float)) for m in models], axis=0)
        tr_pred_a = np.mean([m.predict(TA.loc[tr_ids, feats].to_numpy(float)) for m in models], axis=0)
        rho = fit_rho(tr_pred_h, tr_pred_a, TH.loc[tr_ids, "goals"].to_numpy(), TA.loc[tr_ids, "goals"].to_numpy())
        fold = {"year": int(year), "rho": rho}
        fold["model"], P, o = evaluate(lh, la, hg, ag, rho)
        fold["ratingsOnly"], _, _ = evaluate(bh, ba, hg, ag, rho)
        # Same metrics restricted to the Brasileirão.
        bra = (H.loc[ids, "lg"] == "bra.1").to_numpy()
        if bra.sum() > 50:
            fold["brasileirao"], Pb, ob = evaluate(lh[bra], la[bra], hg[bra], ag[bra], rho)
            fold["brasileiraoRatingsOnly"], _, _ = evaluate(bh[bra], ba[bra], hg[bra], ag[bra], rho)
        # Bookmaker benchmark (margin removed) where odds exist.
        hasodds = H.loc[ids, "p_home"].notna().to_numpy()
        if hasodds.sum() > 50:
            Pm = H.loc[ids, ["p_home", "p_draw", "p_away"]].to_numpy()[hasodds]
            om = o[hasodds]
            fold["bookmaker"] = {"n": int(hasodds.sum()), "rps": float(np.mean([rps(p, k) for p, k in zip(Pm, om)])),
                                 "logLoss": float(-np.mean(np.log(Pm[np.arange(len(om)), om]))), "accuracy": float(np.mean(Pm.argmax(1) == om))}
            Pmod = P[hasodds]
            fold["modelOnOddsMatches"] = {"rps": float(np.mean([rps(p, k) for p, k in zip(Pmod, om)]))}
            # Best blend of model and market.
            best = min(((w, np.mean([rps(w * a + (1 - w) * b, k) for a, b, k in zip(Pmod, Pm, om)])) for w in np.arange(0, 1.001, 0.05)), key=lambda t: t[1])
            fold["blend"] = {"modelWeight": round(float(best[0]), 2), "rps": float(best[1])}
            # Market vs model per league.
            lgs = H.loc[ids, "lg"].to_numpy()[hasodds]
            fold["byLeague"] = {lg: {"n": int((lgs == lg).sum()),
                                     "model": float(np.mean([rps(p, k) for p, k, l in zip(Pmod, om, lgs) if l == lg])),
                                     "bookmaker": float(np.mean([rps(p, k) for p, k, l in zip(Pm, om, lgs) if l == lg]))}
                                for lg in sorted(set(lgs))}
        if year == test_year:
            # Reliability diagram for the Brasileirão (out of sample): predicted vs observed frequency.
            bins = [{"p": 0.0, "o": 0.0, "n": 0} for _ in range(10)]
            for pr, oc, b in zip(P, o, bra):
                if not b:
                    continue
                for j in range(3):
                    k = min(9, int(pr[j] * 10)); bins[k]["p"] += pr[j]; bins[k]["o"] += float(oc == j); bins[k]["n"] += 1
            report["calibration"] = [{"pred": c["p"] / c["n"], "obs": c["o"] / c["n"], "n": c["n"]} for c in bins if c["n"] >= 8]
            # Out-of-sample pre-match forecasts for this season (model trained on earlier years only).
            for i, mid in enumerate(ids):
                if H.loc[mid, "lg"] in ("bra.1", "bra.2"):
                    priors[str(mid)] = [round(float(v), 4) for v in (*P[i], lh[i], la[i])]
        report["folds"].append(fold)
        print(json.dumps(fold, indent=1))

    # Feature importance (permutation on the last fold, grouped by feature).
    imp = {}
    last = df[df["date"].dt.year == test_year]
    Xl, yl = last[feats].to_numpy(float), last["goals"].to_numpy(float)
    def dev(pred):
        pred = np.clip(pred, 1e-6, None)
        return float(np.mean(pred - yl * np.log(pred)))
    base_dev = dev(np.mean([m.predict(Xl) for m in models], axis=0))
    rng = np.random.default_rng(0)
    for j, f in enumerate(feats):
        Xp = Xl.copy(); Xp[:, j] = rng.permutation(Xp[:, j])
        imp[f] = dev(np.mean([m.predict(Xp) for m in models], axis=0)) - base_dev
    report["importance"] = dict(sorted(imp.items(), key=lambda kv: -kv[1]))

    # Final model on all data (3 seeds averaged in the browser).
    X, y = df[feats].to_numpy(float), df["goals"].to_numpy(float)
    finals = [make_model(s).fit(X, y, sample_weight=weights(df)) for s in range(3)]
    ids, H, A, _ = pair(df)
    ph = np.mean([m.predict(H.loc[ids, feats].to_numpy(float)) for m in finals], axis=0)
    pa = np.mean([m.predict(A.loc[ids, feats].to_numpy(float)) for m in finals], axis=0)
    rho = fit_rho(ph, pa, H.loc[ids, "goals"].to_numpy(), A.loc[ids, "goals"].to_numpy())
    medians = {f: (None if np.isnan(v) else float(v)) for f, v in zip(feats, np.nanmedian(df[feats].to_numpy(float), axis=0))}
    blend = next((f["blend"]["modelWeight"] for f in reversed(report["folds"]) if "blend" in f), 0.6)
    model = {"version": 2, "trainedAt": pd.Timestamp.utcnow().isoformat(), "features": feats, "rho": rho,
             "medians": medians, "marketWeight": round(1 - blend, 2),
             "ensemble": [export_trees(m, feats) for m in finals]}
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "model.json").write_text(json.dumps(model, separators=(",", ":"), allow_nan=False))
    report["trainedAt"] = model["trainedAt"]; report["rho"] = rho
    (OUT / "report.json").write_text(json.dumps(report, indent=1))
    (OUT / "priors.json").write_text(json.dumps(priors, separators=(",", ":")))
    state = json.loads((OUT / "state.json").read_text(encoding="utf-8"))
    (OUT / "meta.json").write_text(json.dumps({"trainedAt": model["trainedAt"], "snapshotAsOf": state["asOf"]}))
    print(f"Saved model ({sum(len(e['trees']) for e in model['ensemble'])} trees), rho={rho}")


if __name__ == "__main__":
    main()
