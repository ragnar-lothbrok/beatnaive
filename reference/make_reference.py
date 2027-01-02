"""Makes reference/reference.json: results from statsmodels and statsforecast on fixed settings.

The tests compare this tool's own code with these numbers. To remake the file:

    python3 -m venv .venv && .venv/bin/pip install -r reference/requirements.txt
    .venv/bin/python reference/make_reference.py
"""
import json
import math
import pathlib

import numpy as np
import statsforecast
import statsmodels
import statsmodels.api as sm
from statsforecast.models import TSB
from statsmodels.tsa.holtwinters import ExponentialSmoothing

M = 12
# A fixed, made-up monthly series: level, growth, a yearly shape and a wobble that is not random.
y = [round((120 + 1.7 * t) * (1 + 0.25 * math.sin(2 * math.pi * t / M)) + 9 * math.sin(t * 1.3) + 5 * math.cos(t * 0.37), 3)
     for t in range(60)]
season_add = [round(30 * math.sin(2 * math.pi * i / M), 3) for i in range(M)]
season_mul = [round(1 + 0.25 * math.sin(2 * math.pi * i / M), 3) for i in range(M)]
slow = [0, 3, 0, 0, 5, 0, 0, 0, 2, 4, 0, 0, 0, 1, 0, 6, 0, 0, 3, 0, 0, 0, 0, 2, 0, 5, 0, 0, 1, 0]

cases = [
    dict(name="simple", alpha=0.3, level0=118.0),
    dict(name="trend", alpha=0.4, beta=0.15, level0=118.0, trend0=1.5, trend=True),
    dict(name="damped trend", alpha=0.4, beta=0.15, phi=0.9, level0=118.0, trend0=1.5, trend=True),
    dict(name="seasonal, additive", alpha=0.35, beta=0.1, gamma=0.2, level0=118.0, trend0=1.5, trend=True,
         seasonal="add", season0=season_add, m=M),
    dict(name="seasonal, additive, damped", alpha=0.35, beta=0.1, gamma=0.2, phi=0.95, level0=118.0, trend0=1.5,
         trend=True, seasonal="add", season0=season_add, m=M),
    dict(name="seasonal, multiplicative", alpha=0.35, beta=0.1, gamma=0.2, level0=118.0, trend0=1.5, trend=True,
         seasonal="mul", season0=season_mul, m=M),
]
out = dict(made_with=dict(statsmodels=statsmodels.__version__, statsforecast=statsforecast.__version__),
           y=y, slow=slow, smoothing=[], tsb=[])
for c in cases:
    damped = "phi" in c
    model = ExponentialSmoothing(
        np.array(y), trend="add" if c.get("trend") else None, damped_trend=damped, seasonal=c.get("seasonal"),
        seasonal_periods=c.get("m"), initialization_method="known", initial_level=c["level0"],
        initial_trend=c.get("trend0"), initial_seasonal=c.get("season0"))
    fit = model.fit(smoothing_level=c["alpha"], smoothing_trend=c.get("beta"), smoothing_seasonal=c.get("gamma"),
                    damping_trend=c.get("phi"), optimized=False)
    row = dict(settings=c, fitted=[float(v) for v in fit.fittedvalues], forecast=[float(v) for v in fit.forecast(12)],
               level=float(fit.level[-1]))
    if c.get("trend"):
        row["trend"] = float(fit.trend[-1])
    if c.get("seasonal"):
        # statsmodels 0.15.0 forecasts exactly one season ahead (step 12 here) with the seasonal value from a year
        # earlier than the textbook formula uses. Steps 1 to 11 agree with the textbook. So the latest seasonal
        # values are saved too, and the tests check step 12 against the textbook formula applied to them.
        row["season"] = [float(v) for v in fit.season[-M:]]
        row["statsmodels_step_12_differs"] = True
    out["smoothing"].append(row)
for alpha_d, alpha_p in [(0.2, 0.1), (0.5, 0.3)]:
    model = TSB(alpha_d=alpha_d, alpha_p=alpha_p).fit(np.array(slow, dtype=float))
    out["tsb"].append(dict(alpha_demand=alpha_d, alpha_chance=alpha_p,
                           forecast=[float(v) for v in model.predict(h=3)["mean"]]))
# The two-pattern method without its smoothing step: ordinary least squares on weekday levels, a trend and yearly waves.
n, year, waves = 800, 365.25, 2
daily = [round(300 + [0, -20, -10, 0, 20, 60, 40][t % 7] + 0.05 * t + 80 * math.sin(2 * math.pi * t / year)
               + 30 * math.cos(4 * math.pi * t / year) + 12 * math.sin(t * 1.3), 3) for t in range(n)]


def columns(t):
    row = [1.0 if t % 7 == d else 0.0 for d in range(7)] + [t / n]
    for k in range(1, waves + 1):
        row += [math.sin(2 * math.pi * k * t / year), math.cos(2 * math.pi * k * t / year)]
    return row


ols = sm.OLS(np.array(daily), np.array([columns(t) for t in range(n)])).fit()
out["waves"] = dict(season=7, long=year, waves=waves, y=daily, last=[float(v) for v in ols.fittedvalues[-14:]],
                    next=[float(v) for v in ols.predict(np.array([columns(t) for t in range(n, n + 14)]))])
pathlib.Path(__file__).with_name("reference.json").write_text(json.dumps(out, indent=1) + "\n")
print("wrote reference.json")
