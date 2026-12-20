/**
 * Perceived stress, webcam heart rate (rPPG) and two minutes of guided breathing.
 *
 *   consent -> background, PSS-10 -> stress slider, RSQ -> camera check -> settle 30 s
 *   -> baseline rPPG 60 s -> practice 20 s, breathing flower or control 120 s -> post rPPG 60 s -> camera off
 *   -> stress slider, RSQ, follow-up -> results
 *
 * Written by hand in the layout of a PsychoPy Builder export, for PsychoJS 2026.1.0.
 * Settings: js/config.js. Items: js/questionnaires.js. Consent: consent.html.
 */
import { core, util, visual } from "./lib/psychojs-2026.1.0.js";
import { CONFIG, FORCED_GROUP, PROLIFIC_PID, SIMCAM, WINDOWED } from "./js/config.js";
import { FaceCapture } from "./js/faceCapture.js";
import { PATCH_SCALE } from "./js/patches.js";
import { cannotTakePart, finish, stopped, welcome } from "./js/pages.js";
import { BACKGROUND, FOLLOW_UP, PSS10, RSQ, STRESS_SLIDER } from "./js/questionnaires.js";

const { PsychoJS } = core;
const { Scheduler } = util;

// ---------------------------------------------------------------------------------------
// texts (edit freely)

const TEXT = {
	cameraIntro: "Next, your heart rate is estimated with your camera, from tiny colour changes in your skin.\n\n"
		+ "No picture or video is stored or sent. Only numbers are kept: skin colour and head position.\n\n"
		+ "Sit facing a window or a lamp, about an arm's length from the screen, with your forehead and cheeks uncovered.",
	cameraError: "The camera could not be started. Please allow camera access for this page, "
		+ "close other programs that use the camera, then try again.\n\n",
	searching: "Looking for your face... make sure it is well lit and fully in view.",
	problems: {
		distance: "Please move a little closer to the camera.",
		uneven: "The light comes from one side. Please turn so that the window or lamp is in front of you.",
		dark: "Your face is too dark. Please turn on a light in front of you.",
		slow: "The camera is running slowly. Please add more light, and close other programs and tabs."
	},
	anyway: "You can continue, but the measurement may be less exact.",
	found: "Good, your face is found. Please keep this position until the camera is turned off.",
	stillIntro: () => "Now please sit still and look at the cross for about "
		+ `${Math.round((CONFIG.seconds.settle + CONFIG.seconds.baseline) / 6) / 10} minutes.\n\n`
		+ "Breathe normally, do not talk, and keep your face in view.",
	still: "Please sit still and breathe normally.",
	exercise: {
		breathing: "Next is a two-minute breathing exercise.\n\nSit comfortably. Breathe in gently as the flower opens, "
			+ "and out slowly as it closes. You start with two breaths of practice.\n\n"
			+ "If your mind wanders, just return to the flower. If you feel uncomfortable, breathe normally.",
		control: "Next is a two-minute exercise.\n\nSit comfortably and watch the flower turn. "
			+ "Breathe as you normally do.\n\nIf your mind wanders, just return to the flower."
	},
	exerciseDone: "Well done.",
	postIntro: "Now please sit still and look at the cross for one more minute.\n\n"
		+ "Breathe normally, do not talk, and keep your face in view.",
	cameraOff: "The camera is now off.\n\nA few last questions follow."
};

/** MovieStim that honours its depth; PsychoJS 2026.1.0 leaves every movie behind everything else. */
class LayeredMovieStim extends visual.MovieStim
{
	constructor({ depth = 0, ...options })
	{
		super(options);
		this.setDepth(depth);
	}

	_updateIfNeeded()
	{
		super._updateIfNeeded();
		if (typeof this._pixi !== "undefined")
		{
			this._pixi.zIndex = -this._depth;
		}
	}
}

// ---------------------------------------------------------------------------------------
// consent and device check come first; nothing is loaded or recorded before

if (await welcome())
{
	run();
}

function run()
{
	const group = FORCED_GROUP ?? CONFIG.groups[Math.floor(Math.random() * CONFIG.groups.length)];
	const expInfo = { participant: PROLIFIC_PID, session: "001" };
	const askFor = PROLIFIC_PID ? {} : { participant: "" };

	// results are handled in js/pages.js, not by PsychoJS
	const psychoJS = new PsychoJS({ debug: false, saveResults: false });
	const capture = new FaceCapture(CONFIG);
	// for the automated test and the browser console
	const study = window.study = { capture, CONFIG, group, buttons: [], screen: "" };

	psychoJS.openWindow({
		fullscr: !WINDOWED,
		color: new util.Color([-0.86, -0.86, -0.84]),
		units: "height",
		waitBlanking: true
	});
	psychoJS.schedule(psychoJS.gui.DlgFromDict({
		dictionary: askFor, title: "Heart rate and stress study", text: "Press OK to start."
	}));
	const flow = new Scheduler(psychoJS);
	const cancelled = new Scheduler(psychoJS);
	psychoJS.scheduleCondition(() => psychoJS.gui.dialogComponent.button === "OK", flow, cancelled);
	cancelled.add(() => quit(false));

	const WHITE = new util.Color("white");
	const GREY = new util.Color([-0.35, -0.35, -0.25]);
	const GREEN = new util.Color([-0.6, 0.6, -0.3]);
	const ACCENT = new util.Color([-0.5, 0.1, 0.8]);

	let mouse, mouseWasDown = true;
	let messageText, statusText, fixation, petals, progressText;
	let mainButton, secondButton, backButton;
	let selfView, selfViewFrame, roiShapes;
	let sliderLine, sliderKnob, sliderLeft, sliderRight;
	const optionButtons = new Map(); // one set of buttons per distinct list of answers

	// ---------------------------------------------------------------------------------------
	// helpers

	const winWidth = () => psychoJS.window.size[0] / psychoJS.window.size[1];

	function text(name, options)
	{
		return new visual.TextStim({
			win: psychoJS.window, name, text: "", units: "height", color: WHITE, depth: -8,
			wrapWidth: Math.min(1.2, winWidth() * 0.9), ...options
		});
	}

	function makeButton(label, pos, size)
	{
		const rect = new visual.Rect({
			win: psychoJS.window, name: "button_rect", units: "height", width: size[0], height: size[1], pos,
			fillColor: GREY, lineColor: WHITE, lineWidth: 1, depth: -8
		});
		const caption = text("button_text", {
			text: label, pos, height: Math.min(0.028, size[1] * 0.45), depth: -9, wrapWidth: size[0]
		});
		return { label, pos, rect, caption };
	}

	function showButtons(buttons, show)
	{
		for (const button of buttons)
		{
			button.rect.setAutoDraw(show);
			button.caption.setAutoDraw(show);
		}
		study.buttons = study.buttons.filter((b) => !buttons.includes(b)).concat(show ? buttons : []);
	}

	function setLabel(button, label)
	{
		button.label = label;
		button.caption.setText(label);
	}

	/** The button just clicked, if any. Call once per frame. */
	function clicked()
	{
		const down = mouse.getPressed()[0] === 1;
		const hit = (down && !mouseWasDown) ? study.buttons.find((b) => b.rect.contains(mouse)) : undefined;
		mouseWasDown = down;
		return hit;
	}

	/** The answer buttons for a list of labels, in a row or as a vertical list. */
	function buttonsFor(options, layout)
	{
		const key = layout + "|" + options.join("|");
		if (!optionButtons.has(key))
		{
			const n = options.length;
			const step = Math.min(1.4, winWidth() * 0.94) / n;
			optionButtons.set(key, options.map((label, i) => (layout === "list")
				? makeButton(label, [0, 0.17 - i * 0.08], [0.6, 0.065])
				: makeButton(label, [(i - (n - 1) / 2) * step, -0.08], [step * 0.92, 0.09])));
		}
		return optionButtons.get(key);
	}

	/** Write one row of the trial file. */
	function row(values)
	{
		for (const [name, value] of Object.entries(values))
		{
			psychoJS.experiment.addData(name, value);
		}
		psychoJS.experiment.nextEntry();
	}

	/** Add a routine to the flow. eachFrame returns true when it is over. Escape stops the study. */
	function routine(name, { begin, eachFrame, end })
	{
		flow.add(async () =>
		{
			study.screen = name;
			mouseWasDown = true;
			await begin?.();
			return Scheduler.Event.NEXT;
		});
		flow.add(async () =>
		{
			if (psychoJS.eventManager.getKeys({ keyList: ["escape"] }).length > 0)
			{
				return quit(false);
			}
			return eachFrame() ? Scheduler.Event.NEXT : Scheduler.Event.FLIP_REPEAT;
		});
		flow.add(async () =>
		{
			await end?.();
			return Scheduler.Event.NEXT;
		});
	}

	// ---------------------------------------------------------------------------------------
	// building blocks

	function message(name, getText, label = "Continue")
	{
		routine(name, {
			begin()
			{
				messageText.setText(getText());
				messageText.setAutoDraw(true);
				setLabel(mainButton, label);
				showButtons([mainButton], true);
			},
			eachFrame: () => clicked() === mainButton,
			end()
			{
				messageText.setAutoDraw(false);
				showButtons([mainButton], false);
			}
		});
	}

	/** A questionnaire, one question at a time, with a way back. */
	function questionnaire(quest, time)
	{
		const answers = new Map();
		let index, shownAt, current;

		const show = () =>
		{
			const [id, question, options = quest.options] = quest.items[index];
			study.screen = `${time}_${id}`;
			messageText.setText(question);
			current = buttonsFor(options, quest.layout ?? "row");
			showButtons(current, true);
			showButtons([backButton], index > 0);
			progressText.setText(`${index + 1} / ${quest.items.length}`);
			shownAt = performance.now();
		};

		if (quest.intro)
		{
			message(`${time}_${quest.scale}_intro`, () => quest.intro);
		}
		routine(`${time}_${quest.scale}`, {
			begin()
			{
				index = 0;
				messageText.setPos([0, 0.31]);
				messageText.setAutoDraw(true);
				progressText.setAutoDraw(true);
				show();
			},
			eachFrame()
			{
				const button = clicked();
				if (!button)
				{
					return false;
				}
				showButtons(current, false);
				if (button === backButton)
				{
					index--;
				}
				else
				{
					const choice = current.indexOf(button);
					const [id] = quest.items[index];
					const top = quest.first + current.length - 1;
					const score = (quest.first === undefined) ? ""
						: (quest.reverse.includes(id)) ? top - choice : quest.first + choice;
					// an answer that is changed later replaces the earlier one
					answers.set(id, { response: button.label, score, rt_s: Math.round(performance.now() - shownAt) / 1000 });
					index++;
				}
				if (index === quest.items.length)
				{
					return true;
				}
				show();
				return false;
			},
			end()
			{
				showButtons([backButton], false);
				messageText.setAutoDraw(false);
				messageText.setPos([0, 0.08]);
				progressText.setAutoDraw(false);
				for (const [item] of quest.items)
				{
					row({ trial_type: "answer", time, scale: quest.scale, item, ...answers.get(item) });
				}
			}
		});
	}

	/** "How stressed do you feel right now?", 0-100. No value is shown before the first click. */
	function stressSlider(time)
	{
		const half = 0.45, y = -0.02;
		let value, shownAt;
		const parts = () => [sliderLine, sliderLeft, sliderRight];
		routine(`${time}_stress_slider`, {
			begin()
			{
				value = null;
				messageText.setText(STRESS_SLIDER.question + "\n\nClick on the line.");
				messageText.setPos([0, 0.2]);
				messageText.setAutoDraw(true);
				parts().forEach((stim) => stim.setAutoDraw(true));
				setLabel(mainButton, "Continue");
				shownAt = performance.now();
			},
			eachFrame()
			{
				const held = mouseWasDown;
				if (clicked() === mainButton)
				{
					return true;
				}
				const [mx, my] = mouse.getPos();
				// a press has to start on or near the line; it can then be dragged along it
				if (mouse.getPressed()[0] === 1 && Math.abs(my - y) < 0.06 && Math.abs(mx) < half + 0.03 && (!held || value !== null))
				{
					const x = Math.max(-half, Math.min(half, mx));
					if (value === null)
					{
						sliderKnob.setAutoDraw(true);
						showButtons([mainButton], true);
					}
					value = Math.round((x + half) / (2 * half) * 100);
					sliderKnob.setPos([x, y]);
				}
				return false;
			},
			end()
			{
				row({
					trial_type: "answer", time, scale: "stress_now", item: "stress_now", response: value, score: value,
					rt_s: Math.round(performance.now() - shownAt) / 1000
				});
				[...parts(), sliderKnob, messageText].forEach((stim) => stim.setAutoDraw(false));
				messageText.setPos([0, 0.08]);
				showButtons([mainButton], false);
			}
		});
	}

	/** A timed part during which the camera measures. */
	function timedPart(phase, { begin, eachFrame, end })
	{
		const seconds = CONFIG.seconds[phase];
		let start, firstEvent, rowsBefore;
		routine(phase, {
			begin()
			{
				begin();
				firstEvent = capture.events.length;
				rowsBefore = { all: capture.totalRows, face: capture.faceRows };
				capture.setContext({ phase });
				start = capture.mark(`${phase}_start`);
			},
			eachFrame()
			{
				const t = (performance.now() - start) / 1000;
				eachFrame?.(t);
				return t >= seconds;
			},
			end()
			{
				const stop = capture.mark(`${phase}_end`);
				capture.setContext({ phase: "between" });
				end();
				const frames = capture.totalRows - rowsBefore.all;
				row({
					trial_type: "phase", phase, phase_start_ms: start, phase_end_ms: stop, frames,
					face_found: frames > 0 ? Math.round((capture.faceRows - rowsBefore.face) / frames * 1000) / 1000 : "",
					frame_proc_ms: Math.round(capture.latest.procMs * 10) / 10,
					left_tab: capture.events.slice(firstEvent).some((e) => e.event === "tab_hidden")
				});
			}
		});
	}

	function stillPart(phase)
	{
		timedPart(phase, {
			begin()
			{
				fixation.setAutoDraw(true);
				statusText.setPos([0, -0.2]);
				statusText.setText(TEXT.still);
				statusText.setAutoDraw(true);
			},
			end()
			{
				fixation.setAutoDraw(false);
				statusText.setAutoDraw(false);
			}
		});
	}

	// ---------------------------------------------------------------------------------------
	// initialisation

	async function init()
	{
		const win = psychoJS.window;
		Object.assign(expInfo, askFor);
		expInfo.date = util.MonotonicClock.getDateStr();
		expInfo.expName = CONFIG.expName;
		expInfo.psychopyVersion = "2026.1.0";
		util.addInfoFromUrl(expInfo); // PROLIFIC_PID, STUDY_ID, SESSION_ID
		expInfo.group = group;

		mouse = new core.Mouse({ win });
		messageText = text("messageText", { pos: [0, 0.08], height: 0.034 });
		statusText = text("statusText", { pos: [0, -0.24], height: 0.028 });
		progressText = text("progressText", { pos: [0, 0.45], height: 0.024 });
		fixation = text("fixation", { text: "+", pos: [0, 0], height: 0.08 });
		mainButton = makeButton("Continue", [0, -0.36], [0.34, 0.08]);
		secondButton = makeButton("My camera does not work", [0, -0.46], [0.4, 0.055]);
		backButton = makeButton("Back", [0, -0.44], [0.16, 0.055]);
		// one petal, from the centre of the flower upwards: pointed at the centre, round at the tip
		const petal = Array.from({ length: 48 }, (_, i) =>
		{
			const a = 2 * Math.PI * i / 48;
			return [0.5 * Math.sin(a) * Math.sin(a / 2) ** 1.5, (1 - Math.cos(a)) / 2];
		});
		petals = Array.from({ length: 6 }, (_, i) => new visual.ShapeStim({
			win, name: "petal_" + i, units: "height", vertices: petal, pos: [0, 0.04], size: [0.1, 0.1], ori: i * 60,
			fillColor: new util.Color(i % 2 ? "#6f8cf0" : "#54c6b8"), lineColor: undefined, lineWidth: 0, opacity: 0.6, depth: -2
		}));
		roiShapes = ["forehead", "cheekR", "cheekL"].map((name) => new visual.ShapeStim({
			win, name: "roi_" + name, units: "height", vertices: [[0, 0], [0.01, 0], [0.01, 0.01]],
			lineColor: GREEN, lineWidth: 2, closeShape: true, depth: -6
		}));
		sliderLine = new visual.Rect({
			win, name: "sliderLine", units: "height", width: 0.9, height: 0.008, pos: [0, -0.02],
			fillColor: WHITE, lineColor: WHITE, depth: -7
		});
		sliderKnob = new visual.Polygon({
			win, name: "sliderKnob", units: "height", edges: 48, radius: 0.018, pos: [0, -0.02],
			fillColor: ACCENT, lineColor: WHITE, depth: -9
		});
		sliderLeft = text("sliderLeft", { text: STRESS_SLIDER.left, pos: [-0.45, -0.08], height: 0.024, wrapWidth: 0.3 });
		sliderRight = text("sliderRight", { text: STRESS_SLIDER.right, pos: [0.45, -0.08], height: 0.024, wrapWidth: 0.3 });
		return Scheduler.Event.NEXT;
	}

	// ---------------------------------------------------------------------------------------
	// camera: load the face tracker, turn the camera on, check the picture

	function cameraSetup()
	{
		let state, error;
		const open = () =>
		{
			state = "busy";
			messageText.setText("Getting the camera ready...");
			showButtons([mainButton, secondButton].filter((b) => study.buttons.includes(b)), false);
			(capture.delegate ? Promise.resolve() : capture.init())
				.then(() => capture.openCamera(SIMCAM))
				.then(() => { state = "ready"; }, (e) => { state = "failed"; error = String(e && e.message || e); });
		};
		routine("camera_intro", {
			begin()
			{
				state = "ask";
				messageText.setText(TEXT.cameraIntro);
				messageText.setAutoDraw(true);
				setLabel(mainButton, "Turn on camera");
				showButtons([mainButton], true);
			},
			eachFrame()
			{
				const button = clicked();
				if (state === "ask" && button === mainButton)
				{
					open();
				}
				else if (state === "ask" && button === secondButton)
				{
					quit(false, "This study needs a working camera, so you cannot take part this time. Thank you for trying.");
				}
				else if (state === "failed")
				{
					state = "ask";
					messageText.setText(TEXT.cameraError + `(${error})`);
					setLabel(mainButton, "Try again");
					showButtons([mainButton, secondButton], true);
				}
				return state === "ready";
			},
			end()
			{
				messageText.setAutoDraw(false);
				capture.setContext({ phase: "camera_check" });
				capture.start();
			}
		});

		const height = 0.56, pos = [0, 0.12];
		let width, ready, opened, fineSince, checkedAt, problems;
		routine("camera_check", {
			begin()
			{
				ready = null;
				problems = null;
				opened = performance.now();
				fineSince = checkedAt = 0;
				width = height * capture.video.videoWidth / capture.video.videoHeight;
				selfViewFrame = new visual.Rect({
					win: psychoJS.window, name: "selfViewFrame", units: "height", width: width + 0.008, height: height + 0.008,
					pos, fillColor: new util.Color("black"), lineColor: WHITE, lineWidth: 2, depth: -4
				});
				selfView = new LayeredMovieStim({
					win: psychoJS.window, name: "selfView", movie: capture.video, units: "height", pos, size: [width, height],
					flipHoriz: true, noAudio: true, loop: capture.simulated, autoPlay: true, depth: -5
				});
				selfViewFrame.setAutoDraw(true);
				selfView.setAutoDraw(true);
				statusText.setPos([0, -0.24]);
				statusText.setText(TEXT.searching);
				statusText.setAutoDraw(true);
				setLabel(mainButton, "Continue");
			},
			eachFrame()
			{
				const { polygons } = capture.latest;
				const now = performance.now();
				if (now - checkedAt > 500) // twice a second, so that the advice stays readable
				{
					checkedAt = now;
					problems = cameraProblems();
					fineSince = (problems.length > 0) ? 0 : fineSince || now;
					const { stableSec, patienceSec } = CONFIG.cameraCheck;
					const next = (fineSince > 0 && now - fineSince >= stableSec * 1000) ? "fine"
						: (now - opened > patienceSec * 1000 && problems[0] !== "face") ? "anyway" : "wait";
					const advice = (next === "fine") ? TEXT.found
						: (problems.length === 0) ? "Good, please hold still..."
						: (problems[0] === "face") ? TEXT.searching
						: TEXT.problems[problems[0]] + (next === "anyway" ? "\n" + TEXT.anyway : "");
					statusText.setText(advice);
					if (next !== ready)
					{
						ready = next;
						setLabel(mainButton, next === "anyway" ? "Continue anyway" : "Continue");
						showButtons([mainButton], next !== "wait");
					}
				}
				// outline the skin regions that are measured (mirrored, like the picture)
				const vw = capture.video.videoWidth, vh = capture.video.videoHeight;
				roiShapes.forEach((shape, i) =>
				{
					const poly = polygons && polygons[["forehead", "cheekR", "cheekL"][i]];
					shape.setAutoDraw(Boolean(poly));
					if (poly)
					{
						const vertices = [];
						for (let k = 0; k < poly.length; k += 2)
						{
							vertices.push([pos[0] + (0.5 - poly[k] / vw) * width, pos[1] + (0.5 - poly[k + 1] / vh) * height]);
						}
						shape.setVertices(vertices);
					}
				});
				return clicked() === mainButton;
			},
			async end()
			{
				showButtons([mainButton], false);
				[statusText, selfView, selfViewFrame, ...roiShapes].forEach((stim) => stim.setAutoDraw(false));
				if (CONFIG.camera.lockExposure)
				{
					await capture.lockExposure();
				}
				row({
					trial_type: "session",
					seconds: JSON.stringify(CONFIG.seconds),
					time_origin_ms: performance.timeOrigin,
					camera_settings: cameraSettings(),
					camera_exposure_lock: capture.exposureLock,
					camera_check: (ready === "fine") ? "ok" : problems.join("+") || "ok",
					camera_check_s: Math.round((performance.now() - opened) / 100) / 10,
					face_width_at_check: Math.round(capture.latest.faceWidth * 1000) / 1000,
					brightness_at_check: capture.latest.brightness.map(Math.round).join("/"),
					camera_fps_at_check: Math.round(capture.latest.fps * 10) / 10,
					camera_frame_source: capture.frameSource,
					face_delegate: capture.delegate,
					v4_patch_scale: PATCH_SCALE,
					window_px: psychoJS.window.size.join("x"),
					user_agent: navigator.userAgent
				});
			}
		});
	}

	/** What is wrong with the camera picture, most important first; empty if it is fine. */
	function cameraProblems()
	{
		const { face, faceWidth, brightness, fps } = capture.latest;
		const limits = CONFIG.cameraCheck;
		if (!face)
		{
			return ["face"];
		}
		const [low, high] = [Math.min(...brightness), Math.max(...brightness)];
		return [
			faceWidth < limits.minFaceWidth && "distance",
			low < limits.minBrightness && "dark",
			high / low > limits.maxUnevenness && "uneven",
			fps < limits.minFps && "slow"
		].filter(Boolean);
	}

	/** Camera settings without the identifiers that could recognise the device elsewhere. */
	function cameraSettings()
	{
		const { deviceId, groupId, ...rest } = capture.trackSettings;
		return JSON.stringify(rest);
	}

	// ---------------------------------------------------------------------------------------
	// the exercise

	/** Draw the flower: open from 0 (closed) to 1 (open), turned by some degrees. */
	function drawFlower(open, turn)
	{
		petals.forEach((petal, i) =>
		{
			petal.setSize([0.12 + 0.22 * open, 0.12 + 0.19 * open]);
			petal.setOri(i * 360 / petals.length + turn);
		});
	}

	/**
	 * The practice or the exercise itself. Breathing group: the flower opens and closes with the breath.
	 * Control group: the same flower, half open, turns slowly, so that both groups watch something alike.
	 */
	function flowerPart(phase, wordsForBreaths)
	{
		const { inSec, outSec } = CONFIG.breathing;
		const breath = inSec + outSec;
		let cue;
		timedPart(phase, {
			begin()
			{
				cue = "";
				drawFlower(group === "breathing" ? 0 : 0.5, 0);
				petals.forEach((petal) => petal.setAutoDraw(true));
				statusText.setPos([0, -0.38]);
				statusText.setText("");
				statusText.setAutoDraw(true);
			},
			eachFrame(t)
			{
				// the words fade during the second after the last breath that has them
				statusText.setOpacity(Math.max(0, Math.min(1, 1 - (t - wordsForBreaths * breath))));
				if (group !== "breathing")
				{
					drawFlower(0.5, 6 * (phase === "exercise" ? CONFIG.seconds.practice + t : t));
					if (cue === "")
					{
						cue = "Watch the flower";
						statusText.setText(cue);
					}
					return;
				}
				const inBreath = t % breath;
				const breathingIn = inBreath < inSec;
				const x = breathingIn ? inBreath / inSec : 1 - (inBreath - inSec) / outSec;
				const open = (1 - Math.cos(Math.PI * x)) / 2;
				drawFlower(open, 30 * open);
				const next = breathingIn ? "Breathe in" : "Breathe out";
				if (next !== cue)
				{
					cue = next;
					statusText.setText(cue);
					capture.mark(breathingIn ? "breathe_in" : "breathe_out");
				}
			},
			end()
			{
				petals.forEach((petal) => petal.setAutoDraw(false));
				statusText.setAutoDraw(false);
				statusText.setOpacity(1);
			}
		});
	}

	/** A short text that goes away by itself. */
	function pause(name, words, seconds)
	{
		let start;
		routine(name, {
			begin()
			{
				messageText.setText(words);
				messageText.setAutoDraw(true);
				start = performance.now();
			},
			eachFrame: () => performance.now() - start >= seconds * 1000,
			end: () => messageText.setAutoDraw(false)
		});
	}

	// ---------------------------------------------------------------------------------------
	// saving and quitting

	let quitting = false;
	async function quit(completed, cannot)
	{
		if (quitting)
		{
			return Scheduler.Event.QUIT;
		}
		quitting = true;
		capture.stop();
		const base = `${expInfo.participant || "anonymous"}_${CONFIG.expName}_${expInfo.date}`.replace(/[^\w.-]+/g, "-");
		if (completed)
		{
			row({ trial_type: "end", response: "completed", frames: capture.totalRows });
		}
		const trials = completed ? psychoJS.experiment.getResultAsCsv().replace(/^\ufeff/, "") : "";
		const frames = capture.takeRows();
		await psychoJS.quit({ isCompleted: completed, showOK: false }); // clears the page
		study.screen = "finished";
		if (!completed)
		{
			// leaving early withdraws consent: nothing is uploaded or offered
			cannot ? cannotTakePart(cannot) : stopped();
			return Scheduler.Event.QUIT;
		}
		const files = [{ name: `${base}_trials.csv`, text: trials }];
		if (frames)
		{
			files.push({ name: `${base}_frames.csv`, text: frames.csv });
		}
		for (const { phase, csv } of capture.takePatches())
		{
			files.push({ name: `${base}_patches_${phase}.csv`, text: csv });
		}
		finish(base, files);
		return Scheduler.Event.QUIT;
	}

	// ---------------------------------------------------------------------------------------
	// the order of things

	flow.add(init);
	questionnaire(BACKGROUND, "start");
	questionnaire(PSS10, "start");
	stressSlider("pre");
	questionnaire(RSQ, "pre");
	cameraSetup();
	message("still_intro", TEXT.stillIntro, "Start");
	stillPart("settle");
	stillPart("baseline");
	message("exercise_intro", () => TEXT.exercise[group], "Start");
	flowerPart("practice", Infinity);
	flowerPart("exercise", CONFIG.breathing.wordsForBreaths);
	pause("exercise_done", TEXT.exerciseDone, 3);
	message("post_intro", () => TEXT.postIntro, "Start");
	stillPart("post");
	flow.add(async () =>
	{
		capture.stop();
		return Scheduler.Event.NEXT;
	});
	message("camera_off", () => TEXT.cameraOff);
	stressSlider("post");
	questionnaire(RSQ, "post");
	questionnaire(FOLLOW_UP, "end");
	flow.add(() => quit(true));

	psychoJS.start({ expName: CONFIG.expName, expInfo, resources: [] });
}
