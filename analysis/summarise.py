#!/usr/bin/env python3
"""
One row per participant from the result files: heart rate before and after, and the scale scores.

    python3 analysis/summarise.py DATA_FOLDER --out summary.csv

DATA_FOLDER holds the .zip files, or the ..._trials.csv, ..._frames.csv and ..._patches_....csv files uploaded by
DataPipe. Heart rate is calculated with up to four estimators for baseline and post:
    hr_*          analysis/rppg_pos.py (POS): median over 10 s windows lying completely inside the part
    hr_v4_*       NEXV rppg_hrv_core_v4
    hr_v2mixed_*  NEXV Edge Pulse V2, both models
    hr_v2mcd_*
hr_spread_* is the difference between the highest and the lowest of them: large means unreliable. The NEXV ones
need analysis/paths.json, see analysis/nexv.py. Name the one for your main analysis before looking at results.
snr_* is the signal quality of POS in dB.
fps_*, gaps_* (pauses over 100 ms) and longest_gap_s_* describe the camera. flag_* names the problems of a part, see LIMITS;
empty = none found. Decide in advance which flags exclude a recording.
"""
import argparse
import io
import pathlib
import sys
import zipfile

import numpy as np
import pandas as pd

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from nexv import Nexv, seconds, within  # noqa: E402
from rppg_pos import analyse  # noqa: E402

LIMITS = {"fps": 20, "longest_gap_s": 0.3, "face_found": 0.9, "hr_spread": 5}
METHODS = ["hr", "hr_v4", "hr_v2mixed", "hr_v2mcd"]


def sessions(folder):
	"""Yield (name, trials, frames or None, {part: patches}) for every session; .zip and loose files may be mixed."""
	texts = {}
	for path in sorted(pathlib.Path(folder).rglob("*")):
		if path.suffix == ".zip":
			with zipfile.ZipFile(path) as archive:
				for name in archive.namelist():
					texts[pathlib.PurePosixPath(name).name] = archive.read(name)
		elif path.name.endswith(("_trials.csv", "_frames.csv")) or "_patches_" in path.name:
			texts[path.name] = path.read_bytes()
	for name in sorted(n for n in texts if n.endswith("_trials.csv")):
		base = name[: -len("_trials.csv")]
		frames = texts.get(base + "_frames.csv")
		patches = {phase: pd.read_csv(io.BytesIO(texts[file])) for phase in ("baseline", "post")
			if (file := f"{base}_patches_{phase}.csv") in texts}
		yield base, pd.read_csv(io.BytesIO(texts[name])), None if frames is None else pd.read_csv(io.BytesIO(frames)), patches


def summarise(name, trials, frames, patches, nexv):
	first = trials.iloc[0]
	out = {"file": name, "participant": first.get("participant"), "group": first.get("group"),
		"completed": bool((trials["response"].astype(str) == "completed").any())}
	answers = trials[trials["trial_type"] == "answer"]
	for (time, scale), rows in answers.groupby(["time", "scale"], sort=False):
		if scale in ("background", "follow_up"):
			out.update(dict(zip(rows["item"], rows["response"])))
		else:
			label = {"PSS10": "pss10_sum", "RSQ": f"rsq_mean_{time}", "stress_now": f"stress_{time}"}[scale]
			out[label] = rows["score"].sum() if scale == "PSS10" else rows["score"].mean()
	if "attention_check" in out:
		out["attention_ok"] = out["attention_check"] == "green"
	scale = trials["v4_patch_scale"].max() if "v4_patch_scale" in trials else None
	v2 = {} if frames is None or "v2_tiles" not in frames else nexv.run_v2(frames)
	for _, part in trials[trials["trial_type"] == "phase"].iterrows():
		phase = part["phase"]
		out[f"face_found_{phase}"] = part["face_found"]
		out[f"left_tab_{phase}"] = part["left_tab"]
		if frames is None or phase in ("settle", "practice"):
			continue
		rows = frames[frames["phase"] == phase]
		windows = analyse(rows)
		out[f"hr_{phase}"] = windows["bpm"].median() if len(windows) else float("nan")
		out[f"snr_{phase}"] = windows["snr_db"].median() if len(windows) else float("nan")
		for method, estimates in v2.items():
			out[f"{method}_{phase}"] = within(estimates, rows)
		for method, value in nexv.run_v4(rows, patches.get(phase), scale).items():
			out[f"{method}_{phase}"] = value
		steps = np.diff(seconds(rows))
		out[f"fps_{phase}"] = len(steps) / steps.sum()
		out[f"gaps_{phase}"] = int((steps > 0.1).sum())
		out[f"longest_gap_s_{phase}"] = steps.max()
		rates = [out[key] for m in METHODS if (key := f"{m}_{phase}") in out]
		out[f"hr_spread_{phase}"] = max(rates) - min(rates) if pd.notna(rates).all() else float("nan")
		flags = {"slow camera": out[f"fps_{phase}"] < LIMITS["fps"], "camera gap": out[f"longest_gap_s_{phase}"] > LIMITS["longest_gap_s"],
			"face lost": part["face_found"] < LIMITS["face_found"], "estimators disagree": not out[f"hr_spread_{phase}"] <= LIMITS["hr_spread"],
			"left the tab": bool(part["left_tab"])}
		out[f"flag_{phase}"] = ", ".join(name for name, bad in flags.items() if bad)
	for method in METHODS:
		if f"{method}_post" in out and f"{method}_baseline" in out:
			out[f"{method}_change"] = out[f"{method}_post"] - out[f"{method}_baseline"]
	if "stress_post" in out and "stress_pre" in out:
		out["stress_change"] = out["stress_post"] - out["stress_pre"]
	return out


def main():
	parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
	parser.add_argument("folder")
	parser.add_argument("--out", default="summary.csv")
	args = parser.parse_args()
	nexv = Nexv()
	if not (nexv.v4 and nexv.v2):
		print("analysis/paths.json is missing or incomplete: not all NEXV methods are run")
	table = pd.DataFrame([summarise(*session, nexv) for session in sessions(args.folder)])
	if table.empty:
		raise SystemExit(f"no result files in {args.folder}")
	table.round(3).to_csv(args.out, index=False)
	print(f"{len(table)} session(s) written to {args.out}")


if __name__ == "__main__":
	main()
