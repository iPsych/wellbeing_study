/**
 * FaceCapture: one camera-frame-driven loop that logs what is needed for rPPG.
 *
 * Adapted from the Single_Blind_FER experiment; the pulse measurement is unchanged. It keeps numbers
 * only: there is no code here that stores or sends a picture, a video or facial-expression scores.
 *
 * For each camera frame it logs one row holding
 *   - timing: performance.now() when the frame is processed, and the camera's own frame time
 *   - context: phase of the session and event markers
 *   - face position and head pose (to find movement)
 *   - rPPG: mean RGB of three skin regions (forehead, both cheeks) taken from the uncompressed
 *     frame, plus the mean RGB of the frame's top corners (ambient light)
 *   - the 32 colour tiles of Edge Pulse V2 (js/v2Track.js)
 * and, during the parts named in config.patchPhases, the 172 colour patches of rppg_hrv_core_v4 (js/patches.js).
 */

import { FaceLandmarker } from "../lib/mediapipe/vision_bundle.js";
import { pack, skinPatches } from "./patches.js";
import { EdgeFace } from "./v2Track.js";

/**
 * Skin regions for rPPG, as polygons of MediaPipe face-mesh landmark indices.
 * "R"/"L" are the participant's own right/left. Each polygon is shrunk towards its
 * centroid by ROI_SHRINK to stay clear of brows, hairline and the nasolabial fold.
 */
export const ROIS = {
	forehead: [67, 109, 10, 338, 297, 299, 9, 69],
	cheekR: [117, 118, 101, 36, 206, 207, 187, 147, 123],
	cheekL: [346, 347, 330, 266, 426, 427, 411, 376, 352]
};
const ROI_NAMES = Object.keys(ROIS);
const ROI_SHRINK = 0.85;
const BG_PATCH = 32; // side, in px, of the two frame-corner patches used as ambient reference

const FRAME_COLUMNS = [
	"frame", "t_ms", "cam_media_s", "cam_capture_ms", "cam_presented",
	"phase", "clip", "event",
	"detected", "face", "face_cx", "face_cy", "face_w",
	"head_pitch", "head_yaw", "head_roll", "head_dist",
	...ROI_NAMES.flatMap((n) => [`${n}_r`, `${n}_g`, `${n}_b`, `${n}_n`]),
	"bg_r", "bg_g", "bg_b",
	"v2_tiles", // 32 x RGB, 0-1 stored as 0-65535, base64
	"trial_type" // always "frame"; DataPipe's default check wants a column of this name
];

/** Round to 3 decimals, as a short string. */
function f3(x)
{
	return (Number.isFinite(x)) ? String(Math.round(x * 1000) / 1000) : "";
}

/**
 * Mean RGB inside a polygon, by scanline fill over an ImageData block.
 *
 * @param {Uint8ClampedArray} px - RGBA pixels of the block
 * @param {number} bw - block width
 * @param {number} bh - block height
 * @param {number} ox - x of the block's left edge in frame coordinates
 * @param {number} oy - y of the block's top edge in frame coordinates
 * @param {Array<number>} poly - flat [x0, y0, x1, y1, ...] polygon in frame coordinates
 * @return {number[]} [r, g, b, pixelCount]
 */
export function polygonMeanRGB(px, bw, bh, ox, oy, poly)
{
	const n = poly.length / 2;
	let minY = Infinity, maxY = -Infinity;
	for (let i = 0; i < n; i++)
	{
		minY = Math.min(minY, poly[2 * i + 1]);
		maxY = Math.max(maxY, poly[2 * i + 1]);
	}
	const yStart = Math.max(0, Math.ceil(minY - oy - 0.5));
	const yEnd = Math.min(bh - 1, Math.floor(maxY - oy - 0.5));
	let r = 0, g = 0, b = 0, count = 0;
	const xs = [];
	for (let y = yStart; y <= yEnd; y++)
	{
		const yc = y + oy + 0.5;
		xs.length = 0;
		for (let i = 0, j = n - 1; i < n; j = i++)
		{
			const yi = poly[2 * i + 1], yj = poly[2 * j + 1];
			if ((yi > yc) !== (yj > yc))
			{
				const xi = poly[2 * i], xj = poly[2 * j];
				xs.push(xi + (yc - yi) / (yj - yi) * (xj - xi));
			}
		}
		xs.sort((a, c) => a - c);
		for (let k = 0; k + 1 < xs.length; k += 2)
		{
			const xa = Math.max(0, Math.ceil(xs[k] - ox - 0.5));
			const xb = Math.min(bw - 1, Math.floor(xs[k + 1] - ox - 0.5));
			let p = (y * bw + xa) * 4;
			for (let x = xa; x <= xb; x++, p += 4)
			{
				r += px[p];
				g += px[p + 1];
				b += px[p + 2];
			}
			if (xb >= xa)
			{
				count += xb - xa + 1;
			}
		}
	}
	return (count > 0) ? [r / count, g / count, b / count, count] : [NaN, NaN, NaN, 0];
}

export class FaceCapture
{
	/**
	 * @param {Object} config - the experiment CONFIG (camera and face blocks are used)
	 */
	constructor(config)
	{
		this._config = config;
		this.video = null; // the <video> element showing the camera (or the simulated camera)
		this.stream = null;
		this.simulated = false;
		this.trackSettings = {};
		this.exposureLock = "not attempted";
		this.frameSource = ""; // how camera frames reach the loop, see start()
		this._reader = null;

		this._landmarker = null;
		this.delegate = "";
		this._running = false;
		this._frame = 0;
		this._detectEveryN = Math.max(1, config.face.detectEveryN | 0);

		// context written into every row
		this._phase = "init";
		this._clip = "";
		this._pendingEvents = [];
		this.events = [];

		// pending rows of the frame log, and bookkeeping
		this._rows = [];
		this._patchRows = new Map(); // phase -> rows
		this._tiles = new EdgeFace();
		this._part = 0;
		this.totalRows = 0;
		this.faceRows = 0; // rows in which a face was found

		// most recent tracking state, for on-screen feedback
		this.latest = {
			face: false, faceSince: 0, fps: 0, procMs: 0, polygons: null,
			faceWidth: 0, // share of the picture width
			brightness: [] // mean green of forehead, right cheek, left cheek
		};
		this._landmarks = null;
		this._lastDetectedFace = false;
		this._pose = [NaN, NaN, NaN, NaN];
		this._faceBox = [NaN, NaN, NaN];
		this._recent = [];
		this._changeSince = 0;
		this._detectMs = 0; // typical duration of a frame on which the face is searched

		this._canvas = document.createElement("canvas");
		this._ctx = this._canvas.getContext("2d", { willReadFrequently: true });

		document.addEventListener("visibilitychange", () =>
		{
			this.mark(document.hidden ? "tab_hidden" : "tab_visible");
		});
	}

	/** The header of the frame log. */
	static get header()
	{
		return FRAME_COLUMNS.join(",");
	}

	/** Load the face landmarker (wasm + model are served from the experiment itself). */
	async init()
	{
		const cfg = this._config.face;
		const fileset = { wasmLoaderPath: cfg.wasmLoaderPath, wasmBinaryPath: cfg.wasmBinaryPath };
		const options = (delegate) => ({
			baseOptions: { modelAssetPath: cfg.modelPath, delegate },
			runningMode: "VIDEO",
			numFaces: 1,
			outputFaceBlendshapes: false,
			outputFacialTransformationMatrixes: true
		});
		try
		{
			this._landmarker = await FaceLandmarker.createFromOptions(fileset, options(cfg.delegate));
			this.delegate = cfg.delegate;
		}
		catch (error)
		{
			console.warn("face landmarker: falling back to the CPU delegate", error);
			this._landmarker = await FaceLandmarker.createFromOptions(fileset, options("CPU"));
			this.delegate = "CPU";
		}
	}

	/**
	 * Open the camera. Must be called from a user gesture on some browsers.
	 *
	 * @param {string} [simulatedSource] - URL of a video file to use in place of the camera
	 *   (testing only: index.html?simcam=<url>)
	 */
	async openCamera(simulatedSource)
	{
		const cam = this._config.camera;
		const video = document.createElement("video");
		video.muted = true;
		video.playsInline = true;
		video.autoplay = true;
		// kept in the document (but out of sight) so that frame callbacks keep firing
		video.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none;";
		document.body.appendChild(video);

		if (simulatedSource)
		{
			this.simulated = true;
			video.src = simulatedSource;
			video.loop = true;
			this.trackSettings = { simulated: simulatedSource };
		}
		else
		{
			this.stream = await navigator.mediaDevices.getUserMedia({
				audio: false,
				video: {
					facingMode: "user",
					width: { ideal: cam.width },
					height: { ideal: cam.height },
					frameRate: { ideal: cam.frameRate }
				}
			});
			video.srcObject = this.stream;
			this.trackSettings = this.stream.getVideoTracks()[0].getSettings();
		}

		await new Promise((resolve, reject) =>
		{
			video.addEventListener("loadeddata", resolve, { once: true });
			video.addEventListener("error", () => reject(new Error("the camera video could not be loaded")), { once: true });
		});
		await video.play();

		this.video = video;
		this._canvas.width = video.videoWidth;
		this._canvas.height = video.videoHeight;
	}

	/**
	 * Try to freeze exposure, white balance and focus, so that the camera's automatic
	 * corrections do not masquerade as (or cancel) the pulse signal.
	 *
	 * @return {string} what was locked, for the data file
	 */
	async lockExposure()
	{
		if (!this.stream)
		{
			this.exposureLock = "n/a (simulated camera)";
			return this.exposureLock;
		}
		const track = this.stream.getVideoTracks()[0];
		const caps = (typeof track.getCapabilities === "function") ? track.getCapabilities() : {};
		const advanced = {};
		for (const mode of ["exposureMode", "whiteBalanceMode", "focusMode"])
		{
			if (Array.isArray(caps[mode]) && caps[mode].includes("manual"))
			{
				advanced[mode] = "manual";
			}
		}
		if (Object.keys(advanced).length === 0)
		{
			this.exposureLock = "unsupported";
		}
		else
		{
			try
			{
				await track.applyConstraints({ advanced: [advanced] });
				this.exposureLock = Object.keys(advanced).join("+");
			}
			catch (error)
			{
				this.exposureLock = "failed: " + error.name;
			}
		}
		this.trackSettings = track.getSettings();
		this.mark("exposure_lock:" + this.exposureLock);
		return this.exposureLock;
	}

	/** Start the per-frame loop. */
	start()
	{
		if (this._running)
		{
			return;
		}
		this._running = true;
		const video = this.video;

		// Chrome and Edge: read the frames straight from the camera track. Every frame is delivered,
		// with its capture timestamp, however busy the page is. (requestVideoFrameCallback, below,
		// is tied to screen updates and silently skips frames when a callback takes long, which the
		// face tracker does: about a quarter of the frames were lost that way in testing.)
		let track = null;
		try
		{
			const source = this.stream || (typeof video.captureStream === "function" ? video.captureStream() : null);
			track = source ? source.getVideoTracks()[0] : null;
		}
		catch (error)
		{
			track = null;
		}
		if (track && typeof MediaStreamTrackProcessor === "function")
		{
			this.frameSource = "track-processor";
			this._reader = new MediaStreamTrackProcessor({ track, maxBufferSize: 8 }).readable.getReader();
			const pump = async () =>
			{
				while (this._running)
				{
					const { value: frame, done } = await this._reader.read();
					if (done)
					{
						break;
					}
					try
					{
						if (this._running)
						{
							this._processFrame({ mediaTime: frame.timestamp / 1e6 }, frame);
						}
					}
					finally
					{
						frame.close();
					}
				}
			};
			pump().catch((error) => console.error("the camera frame reader stopped", error));
			return;
		}

		if (typeof video.requestVideoFrameCallback === "function")
		{
			this.frameSource = "video-frame-callback";
			const onFrame = (now, metadata) =>
			{
				if (!this._running)
				{
					return;
				}
				this._processFrame(metadata);
				video.requestVideoFrameCallback(onFrame);
			};
			video.requestVideoFrameCallback(onFrame);
		}
		else
		{
			// older browsers: poll on animation frames and process when the video has advanced
			this.frameSource = "animation-frame";
			let lastTime = -1;
			const poll = () =>
			{
				if (!this._running)
				{
					return;
				}
				if (video.currentTime !== lastTime)
				{
					lastTime = video.currentTime;
					this._processFrame({ mediaTime: video.currentTime });
				}
				requestAnimationFrame(poll);
			};
			requestAnimationFrame(poll);
		}
	}

	/** Stop the loop and release the camera. */
	stop()
	{
		this._running = false;
		if (this._reader)
		{
			this._reader.cancel().catch(() => {});
			this._reader = null;
		}
		if (this.stream)
		{
			this.stream.getTracks().forEach((track) => track.stop());
		}
		if (this.video)
		{
			this.video.pause();
			this.video.remove();
		}
	}

	/**
	 * Set the context written into every subsequent row.
	 *
	 * @param {Object} context
	 * @param {string} [context.phase] - e.g. "baseline", "call", "probe"
	 * @param {string} [context.clip] - optional label, unused in this study
	 */
	setContext({ phase, clip } = {})
	{
		if (typeof phase !== "undefined")
		{
			this._phase = phase;
		}
		if (typeof clip !== "undefined")
		{
			this._clip = clip;
		}
	}

	/**
	 * Drop an event marker: it is written into the next row of the frame log, and
	 * kept (with its own timestamp) in this.events.
	 *
	 * @param {string} name
	 * @return {number} the performance.now() timestamp of the marker, in ms
	 */
	mark(name)
	{
		const t = performance.now();
		this._pendingEvents.push(name);
		this.events.push({ t_ms: t, event: name, frame: this._frame });
		return t;
	}

	/**
	 * Take the pending rows of the frame log as a CSV string (with header) and clear them.
	 *
	 * @return {{part: number, rows: number, csv: string}|null} null if nothing is pending
	 */
	takeRows()
	{
		if (this._rows.length === 0)
		{
			return null;
		}
		const rows = this._rows;
		this._rows = [];
		this._part++;
		return { part: this._part, rows: rows.length, csv: FaceCapture.header + "\n" + rows.join("\n") + "\n" };
	}

	/** The colour patches of each recorded part, as CSV text; "frame" is the row number in the frame log. */
	takePatches()
	{
		return [...this._patchRows].map(([phase, rows]) => ({ phase, csv: "frame,v4_patches,trial_type\n" + rows.join("\n") + "\n" }));
	}

	/** Put rows taken with takeRows back at the front of the queue (e.g. after a failed upload). */
	restoreRows(chunk)
	{
		const lines = chunk.csv.trimEnd().split("\n").slice(1);
		this._rows = lines.concat(this._rows);
		this._part--;
	}

	get pendingRows()
	{
		return this._rows.length;
	}

	/**
	 * Process one camera frame.
	 *
	 * @protected
	 * @param {Object} metadata - mediaTime (s) and, where the browser gives them, captureTime and presentedFrames
	 * @param {CanvasImageSource} [image] - the frame itself; by default, what the camera <video> currently shows
	 */
	_processFrame(metadata, image = this.video)
	{
		const t = performance.now();
		const w = this._canvas.width, h = this._canvas.height;
		const ctx = this._ctx;
		ctx.drawImage(image, 0, 0, w, h);

		// face landmarks, blendshapes and head pose (the landmarker sees the same pixels as the ROIs)
		const detect = (this._frame % this._detectEveryN === 0);
		if (detect)
		{
			let result = null;
			try
			{
				result = this._landmarker.detectForVideo(this._canvas, t);
			}
			catch (error)
			{
				console.warn("face landmarker error", error);
			}
			if (result && result.faceLandmarks.length > 0)
			{
				this._landmarks = result.faceLandmarks[0];
				this._lastDetectedFace = true;
				this._pose = FaceCapture._headPose(result.facialTransformationMatrixes[0]);
			}
			else
			{
				this._landmarks = null;
				this._lastDetectedFace = false;
			}
		}
		const face = this._lastDetectedFace;
		if (face && !this.latest.face)
		{
			this.latest.faceSince = t;
		}
		this.latest.face = face;

		const pixels = ctx.getImageData(0, 0, w, h).data;

		// skin regions: mean RGB from the uncompressed frame
		const roiValues = [];
		let polygons = null;
		if (face)
		{
			const lm = this._landmarks;
			let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
			let fx0 = Infinity, fx1 = -Infinity, fy0 = Infinity, fy1 = -Infinity;
			for (let i = 0; i < lm.length; i++)
			{
				fx0 = Math.min(fx0, lm[i].x);
				fx1 = Math.max(fx1, lm[i].x);
				fy0 = Math.min(fy0, lm[i].y);
				fy1 = Math.max(fy1, lm[i].y);
			}
			this._faceBox = [(fx0 + fx1) / 2, (fy0 + fy1) / 2, fx1 - fx0];

			polygons = {};
			for (const name of ROI_NAMES)
			{
				const indices = ROIS[name];
				const poly = new Array(indices.length * 2);
				let cx = 0, cy = 0;
				for (let i = 0; i < indices.length; i++)
				{
					poly[2 * i] = lm[indices[i]].x * w;
					poly[2 * i + 1] = lm[indices[i]].y * h;
					cx += poly[2 * i];
					cy += poly[2 * i + 1];
				}
				cx /= indices.length;
				cy /= indices.length;
				for (let i = 0; i < indices.length; i++)
				{
					poly[2 * i] = cx + (poly[2 * i] - cx) * ROI_SHRINK;
					poly[2 * i + 1] = cy + (poly[2 * i + 1] - cy) * ROI_SHRINK;
					x0 = Math.min(x0, poly[2 * i]);
					x1 = Math.max(x1, poly[2 * i]);
					y0 = Math.min(y0, poly[2 * i + 1]);
					y1 = Math.max(y1, poly[2 * i + 1]);
				}
				polygons[name] = poly;
			}
			x0 = Math.max(0, Math.floor(x0));
			y0 = Math.max(0, Math.floor(y0));
			x1 = Math.min(w, Math.ceil(x1));
			y1 = Math.min(h, Math.ceil(y1));
			if (x1 > x0 && y1 > y0)
			{
				for (const name of ROI_NAMES)
				{
					const [r, g, b, n] = polygonMeanRGB(pixels, w, h, 0, 0, polygons[name]);
					roiValues.push(f3(r), f3(g), f3(b), n);
				}
			}
		}
		if (roiValues.length === 0)
		{
			for (let i = 0; i < ROI_NAMES.length; i++)
			{
				roiValues.push("", "", "", 0);
			}
		}
		this.latest.polygons = polygons;
		this.latest.faceWidth = face ? this._faceBox[2] : 0;
		this.latest.brightness = face ? [roiValues[1], roiValues[5], roiValues[9]].map(Number) : [];

		// Edge Pulse V2: its tracker is (re)started from the position of the face, forehead to chin
		let box = null;
		if (face)
		{
			const top = this._landmarks[10], chin = this._landmarks[152];
			const size = Math.hypot((top.x - chin.x) * w, (top.y - chin.y) * h) / 0.94;
			box = [(top.x + chin.x) / 2 * w - size / 2, (top.y + chin.y) / 2 * h - 0.52 * size, size];
		}
		const tiles = this._tiles.update(pixels, w, h, metadata.mediaTime, box);

		// rppg_hrv_core_v4
		if (this._config.patchPhases.includes(this._phase))
		{
			const patches = face ? skinPatches(pixels, w, h, this._landmarks) : null;
			if (!this._patchRows.has(this._phase))
			{
				this._patchRows.set(this._phase, []);
			}
			this._patchRows.get(this._phase).push(`${this._frame},${patches ? pack(patches) : ""},patches`);
		}

		// ambient reference: the two top corners of the frame
		const bg = [0, 0, 0];
		for (const bx of [0, w - BG_PATCH])
		{
			const data = ctx.getImageData(bx, 0, BG_PATCH, BG_PATCH).data;
			for (let p = 0; p < data.length; p += 4)
			{
				bg[0] += data[p];
				bg[1] += data[p + 1];
				bg[2] += data[p + 2];
			}
		}
		const bgN = 2 * BG_PATCH * BG_PATCH;

		const events = this._pendingEvents.join("|");
		this._pendingEvents.length = 0;

		const row = [
			this._frame, f3(t), f3(metadata.mediaTime),
			f3(metadata.captureTime), (metadata.presentedFrames ?? ""),
			this._phase, this._clip, events,
			detect ? 1 : 0, face ? 1 : 0,
			face ? f3(this._faceBox[0]) : "", face ? f3(this._faceBox[1]) : "", face ? f3(this._faceBox[2]) : "",
			face ? f3(this._pose[0]) : "", face ? f3(this._pose[1]) : "", face ? f3(this._pose[2]) : "",
			face ? f3(this._pose[3]) : "",
			...roiValues,
			f3(bg[0] / bgN), f3(bg[1] / bgN), f3(bg[2] / bgN),
			tiles ? pack(Uint16Array.from(tiles.rgb, (v) => Math.round(v * 65535))) : "", "frame"
		];
		this._rows.push(row.join(","));
		this.totalRows++;
		this.faceRows += face ? 1 : 0;
		this._frame++;

		// duration of this frame's processing; the first frames are slow on every computer and do not count
		const done = performance.now();
		const smooth = (old, value) => (old === 0 ? value : 0.97 * old + 0.03 * value);
		if (this._frame > 60)
		{
			this.latest.procMs = smooth(this.latest.procMs, done - t);
			if (detect)
			{
				this._detectMs = smooth(this._detectMs, done - t);
			}
		}
		this._recent.push(t);
		while (this._recent[0] < t - 2000)
		{
			this._recent.shift();
		}
		if (this._recent.length > 1 && t - this._recent[0] > 1000)
		{
			// frames per second over the last two seconds
			this.latest.fps = 1000 * (this._recent.length - 1) / (t - this._recent[0]);
		}

		// if the computer cannot keep up for 5 s, search the face on every other frame; go back when it can
		const normal = Math.max(1, this._config.face.detectEveryN | 0);
		const limit = this._config.face.maxProcMs;
		const wanted = (this._detectMs > limit) ? Math.max(2, normal) : (this._detectMs < 0.7 * limit) ? normal : this._detectEveryN;
		if (wanted === this._detectEveryN)
		{
			this._changeSince = 0;
		}
		else if (this._changeSince === 0)
		{
			this._changeSince = t;
		}
		else if (t - this._changeSince > 5000)
		{
			this._detectEveryN = wanted;
			this._changeSince = 0;
			this.mark("detect_every_" + wanted);
		}
	}

	/**
	 * Head pose from MediaPipe's facial transformation matrix (4x4, column-major).
	 *
	 * @protected
	 * @return {number[]} [pitch, yaw, roll] in degrees, and the distance to the camera in cm (approximate)
	 */
	static _headPose(matrix)
	{
		if (!matrix || !matrix.data)
		{
			return [NaN, NaN, NaN, NaN];
		}
		const m = matrix.data;
		const r00 = m[0], r10 = m[1], r20 = m[2], r21 = m[6], r22 = m[10];
		const deg = 180 / Math.PI;
		const pitch = Math.atan2(r21, r22) * deg;
		const yaw = Math.atan2(-r20, Math.hypot(r00, r10)) * deg;
		const roll = Math.atan2(r10, r00) * deg;
		return [pitch, yaw, roll, -m[14]];
	}
}
