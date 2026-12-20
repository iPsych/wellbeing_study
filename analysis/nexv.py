"""
Heart rate with the two NEXV methods, run on the numbers saved by the study. Both use the original files,
unchanged, from where they are on this computer; they are not part of the published page.

    v4        rppg_hrv_core_v4.py     172 skin patches, POS, wavelet beat detection; also HRV
    v2mixed,  Edge Pulse V2           32 colour tiles, small neural network (the C code in V2/edge_pulse is
    v2mcd                             compiled for this computer in a temporary folder)

Where they are is read from analysis/paths.json (not published), for example
    {"v4": "/.../NEXV_rPPG/rppg_hrv_core_v4.py", "v2": "/.../NEXV_rPPG/V2/edge_pulse"}
Needs numpy, scipy, pandas, opencv-python, PyWavelets and a C compiler.
"""
import base64
import importlib.util
import json
import pathlib
import shutil
import subprocess
import tempfile

import numpy as np

HERE = pathlib.Path(__file__).parent


def load(name, path):
	spec = importlib.util.spec_from_file_location(name, path)
	module = importlib.util.module_from_spec(spec)
	spec.loader.exec_module(module)
	return module


def unpack(text, shape):
	"""One frame of whole numbers stored as base64, or None."""
	if not isinstance(text, str) or not text:
		return None
	return np.frombuffer(base64.b64decode(text), dtype="<u2").reshape(shape)


def seconds(frames):
	"""The camera's own frame times; processing times if those do not increase steadily."""
	t = frames["cam_media_s"].to_numpy(dtype=float)
	if np.isfinite(t).all() and (np.diff(t) > 0).all():
		return t
	return frames["t_ms"].to_numpy(dtype=float) / 1000


class Nexv:
	def __init__(self):
		file = HERE / "paths.json"
		paths = json.loads(file.read_text()) if file.exists() else {}
		self.v4 = load("rppg_hrv_core_v4", paths["v4"]) if paths.get("v4") else None
		self.v2 = {}
		self._folder = tempfile.TemporaryDirectory()
		for model in ("mixed", "mcd") if paths.get("v2") else ():
			build = pathlib.Path(self._folder.name) / model
			build.mkdir()
			for name in ("pulse.c", "pulse.h", "hr.c", "hr.h", "stream.py"):
				shutil.copy(pathlib.Path(paths["v2"]) / name, build)
			shutil.copytree(pathlib.Path(paths["v2"]) / model, build / model)
			subprocess.run(["cc", f'-DWEIGHT_FILE="{model}/weights.h"', "-O3", "-std=c99", "-fPIC", "-shared", "pulse.c", "hr.c",
				"-lm", "-o", "libpulse.so"], cwd=build, check=True)
			self.v2[model] = load(f"edge_pulse_{model}", build / "stream.py")

	def run_v4(self, frames, patches, scale):
		"""One part of the session. patches: the rows of its ..._patches_PART.csv file."""
		if self.v4 is None or patches is None:
			return {}
		frames = frames.merge(patches[["frame", "v4_patches"]], on="frame", how="left")
		rgb = np.full((len(frames), 172, 3), np.nan)
		for i, text in enumerate(frames["v4_patches"]):
			values = unpack(text, (172, 3))
			if values is not None:
				rgb[i] = np.where(values == 65535, np.nan, values / scale)
		t = seconds(frames)
		# v4 expects evenly spaced frames: put them on an even grid. Where the camera delivered nothing for more
		# than 100 ms the grid is left empty, which v4 treats like a lost face.
		step = float(np.median(np.diff(t)))
		grid = np.arange(t[0], t[-1], step)
		after = np.searchsorted(t, grid, side="right").clip(1, len(t) - 1)
		share = ((grid - t[after - 1]) / (t[after] - t[after - 1]))[:, None, None]
		rgb = (1 - share) * rgb[after - 1] + share * rgb[after]
		rgb[(t[after] - t[after - 1]) > 0.1] = np.nan
		# mean colour of the visible patches, 0 where the face is lost, as the original does for video files
		seen = np.isfinite(rgb).all(axis=2)
		mean = np.where(seen[..., None], rgb, 0).sum(axis=1) / np.maximum(seen.sum(axis=1), 1)[:, None]
		result = self.v4.analyze_v3(list(mean.T), 1 / step, patches=rgb)
		return {"hr_v4": result["HR_bpm"], "rmssd_v4": result["RMSSD_ms"], "sdnn_v4": result["SDNN_ms"],
			"source_v4": result["bvp_source"]}

	def run_v2(self, frames):
		"""The whole session: for each model, (time, bpm) once per second; bpm covers the preceding 10 s."""
		t = seconds(frames)
		tiles = [unpack(text, (32, 3)) for text in frames["v2_tiles"]]
		out = {}
		for model, module in self.v2.items():
			pulse, estimates = module.Pulse(), []
			for time, rgb in zip(t, tiles):
				for sample_time, _, bpm in pulse.push(time, None if rgb is None else rgb.astype(np.float32) / 65535):
					if bpm is not None and pulse.samples % 30 == 0:
						estimates.append((sample_time, bpm))
			out[f"hr_v2{model}"] = np.array(estimates).reshape(-1, 2)
		return out


def within(estimates, frames):
	"""Median of the V2 estimates whose 10 s lie completely inside these frames."""
	t = seconds(frames)
	keep = (estimates[:, 0] - 10 >= t[0] - 0.05) & (estimates[:, 0] <= t[-1] + 0.05)
	return float(np.median(estimates[keep, 1])) if keep.any() else float("nan")
