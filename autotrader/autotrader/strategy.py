"""Cross-sectional momentum with a trend filter, sized by inverse volatility.

The same two functions drive live trading and the backtest.
"""

import numpy as np

from .config import Config


def score(closes, cfg: Config):
    """Risk-adjusted momentum for one price series, or None if not scorable.

    Positive = candidate long, negative = candidate short.
    """
    c = np.asarray(closes, dtype=float)
    if len(c) < max(cfg.lookback + cfg.skip, cfg.trend_window, cfg.vol_window) + 1:
        return None
    if not np.all(np.isfinite(c)) or np.any(c <= 0):
        return None
    vol = np.std(np.diff(np.log(c[-cfg.vol_window - 1:])), ddof=1) * np.sqrt(252)
    if vol < 0.02:  # pegged, halted or cash-like
        return None
    end = c[-1 - cfg.skip]
    momentum = end / c[-1 - cfg.skip - cfg.lookback] - 1
    trend = c[-1] / c[-cfg.trend_window:].mean() - 1
    if momentum * trend <= 0:  # the two disagree: no view
        return 0.0, float(vol)
    return float(momentum / vol), float(vol)


def target_weights(scores, cfg: Config, held=(), shortable=(), crypto=()):
    """{symbol: (score, vol)} -> {symbol: signed fraction of equity}.

    Held names are kept while they rank in the top 2N, to limit churn.
    """
    ranked = sorted(
        ((s, abs(sc), sc, vol) for s, (sc, vol) in scores.items()
         if sc > 0 or (sc < 0 and cfg.shorting and s in shortable)),
        key=lambda r: (-r[1], r[0]),
    )
    keep = [r for i, r in enumerate(ranked) if r[0] in held and i < 2 * cfg.positions]
    fresh = [r for r in ranked if r[0] not in held]
    chosen = (keep + fresh)[:cfg.positions]
    if not chosen:
        return {}

    inverse = {r[0]: 1 / max(r[3], 0.10) for r in chosen}
    total = sum(inverse.values())
    # Never put the whole book into a handful of names when few qualify.
    gross = cfg.max_gross * len(chosen) / cfg.positions
    weights = {r[0]: float(np.sign(r[2])) * min(cfg.max_position, gross * inverse[r[0]] / total)
               for r in chosen}

    def cap(symbols, limit):
        used = sum(abs(weights[s]) for s in symbols)
        if used > limit:
            for s in symbols:
                weights[s] *= limit / used

    cap([s for s, w in weights.items() if w < 0], cfg.max_short)
    cap([s for s in weights if s in crypto], cfg.max_crypto)
    return weights
