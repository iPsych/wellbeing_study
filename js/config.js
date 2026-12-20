/**
 * Study configuration. Everything a researcher is likely to change lives here,
 * in js/questionnaires.js (items) and in consent.html (consent text).
 */
export const CONFIG = {
	expName: "stress_rppg",

	// length of each timed part, in seconds
	seconds: {
		settle: 30, // sitting still, so that heart rate steadies; not analysed
		baseline: 60, // first heart-rate measurement
		practice: 20, // learning the exercise: two breaths; keep it a multiple of in + out; not analysed
		exercise: 120, // breathing flower or control
		post: 60 // second heart-rate measurement
	},

	// participants are assigned at random, with equal probability, to one of these
	groups: ["breathing", "control"],

	// breathing guide: 4 s in + 6 s out = 6 breaths per minute
	breathing: {
		inSec: 4,
		outSec: 6,
		wordsForBreaths: 2 // after so many breaths of the exercise, "Breathe in / out" fades and only the flower stays
	},

	// where the results go, see README "Getting the data"
	results: {
		// DataPipe experiment ID (https://pipe.jspsych.org). Empty = no automatic upload.
		dataPipeId: "JJwKfT06CAaC",
		dataPipeUrl: "https://pipe.jspsych.org/api/data/",
		// page where participants can upload the .zip themselves (e.g. a university file drop). Empty = none.
		uploadPageUrl: ""
	},

	// completion codes from your Prolific study (Completion paths), e.g. "C1A2B3C4". Empty = no link shown.
	prolific: {
		complete: "C6Q398XY", // finished, and the data are saved
		noConsent: "C5W957EO", // did not agree to take part
		cannotTakePart: "CW41QQV9" // phone, other browser, or no working camera
	},

	// parts for which the detailed colours for rppg_hrv_core_v4 are kept (about 2.5 MB per minute)
	patchPhases: ["baseline", "post"],

	camera: {
		width: 640,
		height: 480,
		frameRate: 30,
		// try to freeze exposure / white balance / focus once the camera check is passed
		lockExposure: true
	},

	face: {
		wasmLoaderPath: "lib/mediapipe/wasm/vision_wasm_internal.js",
		wasmBinaryPath: "lib/mediapipe/wasm/vision_wasm_internal.wasm",
		modelPath: "resources/models/face_landmarker.task",
		delegate: "GPU", // falls back to "CPU"
		// find the face on every Nth camera frame; skin colour is sampled on every frame.
		// Raised to 2 automatically on slow computers (maxProcMs).
		detectEveryN: 1,
		maxProcMs: 25
	},

	// What the camera check asks for. "Continue" appears once everything has been fine for stableSec;
	// after patienceSec, "Continue anyway" appears, and the open problems are written to the data.
	cameraCheck: {
		stableSec: 2.0,
		patienceSec: 20,
		minFps: 25, // webcams slow down in dim light
		minFaceWidth: 0.22, // share of the picture width
		maxUnevenness: 2.0, // brightest / darkest of forehead and cheeks: light from one side
		minBrightness: 40 // mean green (0-255) of the darkest of them; kept low so as not to penalise dark skin
	}
};

/**
 * Switches for testing. They only work on this computer (localhost), never on the published page:
 *   ?settle=3&baseline=15&practice=10&exercise=20&post=15   shorter parts, in seconds
 *   ?group=breathing|control                    choose the group
 *   ?simcam=test_media/simcam.mp4               a video file instead of the camera
 *   ?datapipe=http://localhost:9000/            another upload address, or "none" for no upload
 *   ?code=TEST123                               a completion code
 *   ?windowed                                   no full screen
 */
const params = new URLSearchParams(window.location.search);
const isLocal = ["localhost", "127.0.0.1"].includes(window.location.hostname);
const test = (name) => (isLocal ? params.get(name) : null);

for (const part of Object.keys(CONFIG.seconds))
{
	if (Number(test(part)) > 0)
	{
		CONFIG.seconds[part] = Number(test(part));
	}
}
if (test("datapipe"))
{
	CONFIG.results.dataPipeUrl = test("datapipe");
	CONFIG.results.dataPipeId = (test("datapipe") === "none") ? "" : "test";
}
if (test("code"))
{
	CONFIG.prolific.complete = test("code");
}
export const SIMCAM = test("simcam");
export const FORCED_GROUP = CONFIG.groups.includes(test("group")) ? test("group") : null;
export const WINDOWED = isLocal && params.has("windowed");
export const PROLIFIC_PID = params.get("PROLIFIC_PID") || "";
