"""Render the backtest JSON into a Markdown evaluation report (docs/reports)."""

import json
import sys
from pathlib import Path

LABEL = {
    "persistence": "Persistence",
    "seasonal_naive_7d": "Seasonal naive (7 d)",
    "climatology": "Climatology",
    "log_ridge": "Ridge regression (log)",
    "random_forest": "Random forest",
    "lightgbm": "LightGBM",
    "lightgbm_no_weather": "LightGBM, no weather",
}


def f(v, d=2):
    return "n/a" if v is None else f"{v:.{d}f}"


def render(rep: dict) -> str:
    d = rep["data"]
    lines = [
        "# Forecast evaluation report",
        "",
        f"Generated {rep['generated_at']} by `qalaair forecast`. Station: OpenAQ location {rep['station']}.",
        f"Target: `{rep['target']}`. Interval level: {rep['interval_level']:.0%} (split conformal, log space).",
        "",
        "## Data",
        "",
        f"- Hourly rows used: {d['hourly_rows']:,} ({d['first_hour_utc']} to {d['last_hour_utc']} UTC)",
        f"- Local days in span: {d['days_total']:,}; days with a valid mean (>= 18 h): {d['days_with_valid_mean']:,}",
    ]
    for k, (a, b) in d["date_ranges"].items():
        lines.append(f"- {k}: issue days {a} to {b}, {d['rows'][k]:,} rows (all horizons)")
    lines += [
        "",
        "## Validation results (model choice)",
        "",
        "Models are ranked on the validation split only. The ablation without weather is not a candidate.",
        "",
        "| Model | MAE 1 day | MAE 2 days | MAE 3 days |",
        "|---|---:|---:|---:|",
    ]
    for name, m in rep["models"].items():
        cells = " | ".join(f(m["by_horizon"][h]["validation"]["mae"]) for h in ("1", "2", "3"))
        lines.append(f"| {LABEL.get(name, name)} | {cells} |")
    chosen = rep["chosen_on_validation"]
    lines += ["", "Chosen: " + "; ".join(f"{h} day: {LABEL.get(chosen[h], chosen[h])}" for h in ("1", "2", "3")) + "."]
    for h in ("1", "2", "3"):
        lines += [
            "",
            f"## Test results, {h}-day lead",
            "",
            "| Model | n | MAE | RMSE | R² | Bias | Skill vs persistence | Interval hit rate | Mean width |",
            "|---|---:|---:|---:|---:|---:|---:|---:|---:|",
        ]
        for name, m in rep["models"].items():
            a = m["by_horizon"][h]["all"]
            lines.append(
                f"| {LABEL.get(name, name)} | {a['n']} | {f(a['mae'])} | {f(a['rmse'])} | {f(a.get('r2'))} | "
                f"{f(a['bias'])} | {f(a.get('skill_vs_persistence', 0) * 100, 1)}% | "
                f"{f(a['coverage'] * 100, 1)}% | {f(a['mean_width'], 1)} |"
            )
    lines += [
        "",
        "## By season (test, 1-day lead, MAE / hit rate)",
        "",
        "| Model | DJF | MAM | JJA | SON |",
        "|---|---|---|---|---|",
    ]
    for name, m in rep["models"].items():
        cells = []
        for s in ("DJF", "MAM", "JJA", "SON"):
            x = m["by_horizon"]["1"].get(f"season_{s}")
            cells.append(f"{f(x['mae'])} / {f(x['coverage'] * 100, 0)}% (n={x['n']})" if x else "n/a")
        lines.append(f"| {LABEL.get(name, name)} | " + " | ".join(cells) + " |")
    lines += [
        "",
        "## Missing input history (test, 1-day lead)",
        "",
        "| Model | 7 prior days complete | 1+ prior days missing |",
        "|---|---|---|",
    ]
    for name, m in rep["models"].items():
        c, i = m["by_horizon"]["1"]["lags_complete"], m["by_horizon"]["1"]["lags_incomplete"]
        lines.append(
            f"| {LABEL.get(name, name)} | MAE {f(c.get('mae'))} (n={c['n']}) | MAE {f(i.get('mae'))} (n={i['n']}) |"
        )
    if rep.get("lightgbm_gain_importance"):
        lines += [
            "",
            "## LightGBM gain importance (top 15, share of total gain)",
            "",
            "| Feature | Share |",
            "|---|---:|",
        ]
        lines += [f"| `{k}` | {v:.1%} |" for k, v in rep["lightgbm_gain_importance"].items()]
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    src, dst = Path(sys.argv[1]), Path(sys.argv[2])
    dst.write_text(render(json.loads(src.read_text(encoding="utf-8"))), encoding="utf-8", newline="\n")
