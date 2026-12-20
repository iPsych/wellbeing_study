#!/usr/bin/env python3
"""
Heart rate from the experiment's frame log, with the POS algorithm
(Wang, den Brinker, Stuijk & de Haan, 2017, IEEE TBME 64(7)).

    python3 analysis/rppg_pos.py DATA_frames.csv            # prints a summary per phase and clip
    python3 analysis/rppg_pos.py DATA_frames.csv --out bpm.csv --plot bpm.png

The frame log holds the mean RGB of three skin regions for every camera frame. They are
combined (weighted by pixel count), resampled to a uniform rate, turned into a pulse signal
with POS, band-passed, and the heart rate is read from the spectrum in sliding windows.
"""
import argparse

import numpy as np
import pandas as pd
from scipy import signal

ROIS = ["forehead", "cheekR", "cheekL"]


def skin_rgb(frames, rois=ROIS):
	"""Pixel-count-weighted mean RGB over the skin regions, one row per frame (NaN without a face)."""
	total = np.zeros((len(frames), 3))
	weight = np.zeros(len(frames))
	for roi in rois:
		n = frames[f"{roi}_n"].to_numpy(dtype=float)
		rgb = frames[[f"{roi}_r", f"{roi}_g", f"{roi}_b"]].to_numpy(dtype=float)
		ok = np.isfinite(rgb).all(axis=1) & (n > 0)
		total[ok] += rgb[ok] * n[ok, None]
		weight[ok] += n[ok]
	with np.errstate(invalid="ignore", divide="ignore"):
		return total / weight[:, None]


def resample(t, x, fs, max_gap=0.5):
	"""Linear interpolation onto a uniform grid; samples inside gaps longer than max_gap are flagged."""
	ok = np.isfinite(x).all(axis=1)
	grid = np.arange(t[0], t[-1], 1 / fs)
	out = np.column_stack([np.interp(grid, t[ok], x[ok, k]) for k in range(x.shape[1])])
	tk = t[ok]
	nxt = np.searchsorted(tk, grid, side="left").clip(1, len(tk) - 1)
	valid = (tk[nxt] - tk[nxt - 1]) <= max_gap
	return grid, out, valid


def pos(rgb, fs, win_sec=1.6):
	"""Plane-orthogonal-to-skin pulse extraction with overlap-adding."""
	n = len(rgb)
	length = int(round(win_sec * fs))
	pulse = np.zeros(n)
	projection = np.array([[0.0, 1.0, -1.0], [-2.0, 1.0, 1.0]])
	for start in range(0, n - length + 1):
		c = rgb[start:start + length]
		s = (c / c.mean(axis=0)) @ projection.T
		p = s[:, 0] + s[:, 0].std() / (s[:, 1].std() + 1e-12) * s[:, 1]
		pulse[start:start + length] += p - p.mean()
	return pulse


def heart_rate(pulse, fs, band=(0.7, 3.0)):
	"""Peak of the spectrum within the band, and a signal-to-noise ratio in dB."""
	nfft = max(2048, int(2 ** np.ceil(np.log2(len(pulse) * 4))))
	freqs, power = signal.periodogram(signal.detrend(pulse), fs, window="hann", nfft=nfft)
	inband = (freqs >= band[0]) & (freqs <= band[1])
	f0 = freqs[inband][np.argmax(power[inband])]
	near = inband & ((np.abs(freqs - f0) <= 0.1) | (np.abs(freqs - 2 * f0) <= 0.1))
	noise = power[inband & ~near].sum()
	snr = 10 * np.log10(power[near].sum() / noise) if noise > 0 else np.inf
	return 60 * f0, snr


def analyse(frames, fs=30.0, window=10.0, step=1.0, band=(0.7, 3.0), time_col="t_ms"):
	"""Sliding-window heart rate. Returns a DataFrame with one row per window."""
	# times in seconds; drop frames whose timestamp does not advance (duplicates, a looping test video)
	t = frames[time_col].to_numpy(dtype=float) / (1.0 if time_col.endswith("_s") else 1000.0)
	keep = np.concatenate([[True], np.diff(t) > 0]) & np.isfinite(t)
	if (~keep).mean() > 0.01 or np.any(np.diff(t[keep]) <= 0):
		raise SystemExit(f"{time_col} does not increase steadily in this file; use --time-col t_ms")
	frames, t = frames[keep], t[keep]
	rgb = skin_rgb(frames)
	if np.isfinite(rgb).all(axis=1).sum() < fs * 2:
		return pd.DataFrame(columns=["t_s", "bpm", "snr_db", "phase", "clip"])
	grid, rgb_u, valid = resample(t, rgb, fs)
	pulse = pos(rgb_u, fs)
	b, a = signal.butter(3, band, btype="bandpass", fs=fs)
	pulse = signal.filtfilt(b, a, pulse)

	index = np.searchsorted(t, grid).clip(0, len(frames) - 1)
	phase = frames["phase"].to_numpy()[index]
	clip = frames["clip"].fillna("").to_numpy()[index]
	n_win, n_step = int(window * fs), int(step * fs)
	rows = []
	for start in range(0, len(grid) - n_win + 1, n_step):
		sl = slice(start, start + n_win)
		if valid[sl].mean() < 0.9:
			continue
		bpm, snr = heart_rate(pulse[sl], fs, band)
		mid = start + n_win // 2
		rows.append({"t_s": grid[mid], "bpm": bpm, "snr_db": snr, "phase": phase[mid], "clip": clip[mid]})
	return pd.DataFrame(rows)


def main():
	parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
	parser.add_argument("frames", help="the *_frames.csv file saved by the experiment")
	parser.add_argument("--fs", type=float, default=30.0, help="resampling rate, Hz")
	parser.add_argument("--window", type=float, default=10.0, help="analysis window, s")
	parser.add_argument("--step", type=float, default=1.0, help="window step, s")
	parser.add_argument("--time-col", default="t_ms",
		help="t_ms (when the frame was processed, default) or cam_media_s (the camera's own frame times)")
	parser.add_argument("--out", help="write the windowed heart rate to this .csv")
	parser.add_argument("--plot", help="write a plot of the heart rate to this image file")
	args = parser.parse_args()

	frames = pd.read_csv(args.frames)
	dt = np.diff(frames["t_ms"].to_numpy())
	print(f"{len(frames)} frames, {frames['t_ms'].iloc[-1] / 1000 - frames['t_ms'].iloc[0] / 1000:.1f} s, "
		f"median rate {1000 / np.median(dt):.1f} fps, face found in {100 * frames['face'].mean():.1f}% of frames")

	result = analyse(frames, args.fs, args.window, args.step, time_col=args.time_col)
	if result.empty:
		print("not enough frames with a face to estimate heart rate")
		return
	summary = result.groupby(["phase", "clip"], sort=False).agg(
		windows=("bpm", "size"), bpm_median=("bpm", "median"), bpm_sd=("bpm", "std"), snr_db=("snr_db", "median"))
	print(summary.round(2).to_string())
	print(f"overall: median {result['bpm'].median():.1f} BPM over {len(result)} windows")
	if args.out:
		result.round(3).to_csv(args.out, index=False)
	if args.plot:
		import matplotlib
		matplotlib.use("Agg")
		import matplotlib.pyplot as plt
		fig, ax = plt.subplots(figsize=(9, 3))
		ax.plot(result["t_s"] - result["t_s"].iloc[0], result["bpm"], lw=1.5)
		ax.set_xlabel("time (s)")
		ax.set_ylabel("heart rate (BPM)")
		fig.tight_layout()
		fig.savefig(args.plot, dpi=150)


if __name__ == "__main__":
	main()
