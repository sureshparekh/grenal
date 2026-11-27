"""Training step (your PC):  python scripts/train_xg.py

Expected-goals (xG) model: the probability that a shot becomes a goal, from its location,
body part, assist type and situation, parsed from ESPN play-by-play (data/raw/shots).
Logistic regression, validated on later seasons. Writes docs/model/xg.json.
"""
import json
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import log_loss, roc_auc_score

ROOT = Path(__file__).resolve().parent.parent
FEATS = ['loc_penalty', 'loc_very_close', 'loc_six_yard', 'loc_difficult_angle', 'loc_centre_box', 'loc_side_box', 'loc_outside_box', 'loc_long_range',
         'header', 'weak_other', 'assisted', 'fast_break', 'set_piece', 'corner', 'free_kick', 'cross', 'through_ball', 'second_half']


def vec(s):
    return [1.0 if f.startswith('loc_') and s.get('loc') == f[4:] else float(s.get(f, 0) or 0) if not f.startswith('loc_') else 0.0 for f in FEATS]


def main():
    rows, years = [], []
    for f in (ROOT / 'data' / 'raw' / 'shots').glob('*.json'):
        d = json.loads(f.read_text(encoding='utf-8'))
        y = int(d['date'][:4])
        for s in d['shots']:
            if s.get('loc') == 'penalty':
                continue
            rows.append((vec(s), s['goal'])); years.append(y)
    pens = []
    for f in (ROOT / 'data' / 'raw' / 'shots').glob('*.json'):
        for s in json.loads(f.read_text(encoding='utf-8'))['shots']:
            if s.get('loc') == 'penalty':
                pens.append(s['goal'])
    X = np.array([r[0] for r in rows]); y = np.array([r[1] for r in rows]); yr = np.array(years)
    print(f"Open-play and set-piece shots: {len(y)}, goals {int(y.sum())} ({y.mean():.3f}); penalties {len(pens)} scored {np.mean(pens):.3f}")
    tr, te = yr <= 2024, yr >= 2025
    m = LogisticRegression(C=1.0, max_iter=2000).fit(X[tr], y[tr])
    p = m.predict_proba(X[te])[:, 1]
    base = np.full_like(p, y[tr].mean())
    print(f"Held-out 2025-26: log loss {log_loss(y[te], p):.4f} vs base rate {log_loss(y[te], base):.4f}; AUC {roc_auc_score(y[te], p):.3f}")
    for f, c in sorted(zip(FEATS, m.coef_[0]), key=lambda t: -abs(t[1])):
        print(f"  {f:18s} {c:+.2f}")
    final = LogisticRegression(C=1.0, max_iter=2000).fit(X, y)
    out = {"features": FEATS, "intercept": float(final.intercept_[0]), "coef": [round(float(c), 5) for c in final.coef_[0]],
           "penalty": round(float(np.mean(pens)), 4) if pens else 0.76, "shots": int(len(y)),
           "heldOut": {"logLoss": float(log_loss(y[te], p)), "base": float(log_loss(y[te], base)), "auc": float(roc_auc_score(y[te], p))}}
    (ROOT / 'docs' / 'model' / 'xg.json').write_text(json.dumps(out, indent=1))
    print('Saved docs/model/xg.json')


if __name__ == '__main__':
    main()
