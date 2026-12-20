// End-to-end test without a camera or a person (needs Google Chrome, node >= 22, python3 with pandas, scipy):
//
//   node tools/dev/run_test.mjs          short parts, about 2 minutes
//   node tools/dev/run_test.mjs --full   the first session with the real durations, about 6 minutes
//
// Clicks through the study in a headless Chrome with a simulated camera (test_media/simcam.mp4, a still
// face with a 72 BPM pulse) and checks the files. Uploads go to a stand-in server on this computer.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const OUT = path.join(ROOT, "test_media/out");
const FULL = process.argv.includes("--full");
const CHROME = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];
const check = (ok, what) => { console.log(ok ? "  ok  " : "  FAIL", what); if (!ok) { problems.push(what); } };

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "stress-rppg-"));

// stand-in for DataPipe, with the checks it makes by default: /flaky refuses the first request, /down refuses all of them
const received = [];
let flaky = 0;
const pipe = http.createServer((request, response) =>
{
	response.setHeader("Access-Control-Allow-Origin", "*");
	response.setHeader("Access-Control-Allow-Headers", "*");
	if (request.method === "OPTIONS") { return response.end(); }
	let body = "";
	request.on("data", (d) => { body += d; }).on("end", () =>
	{
		const rows = body ? JSON.parse(body).data.trimEnd().split("\n") : [""];
		check(rows[0].split(",").includes("trial_type"), "file has the trial_type column DataPipe asks for");
		const refuse = request.url === "/down" || (request.url === "/flaky" && flaky++ === 0);
		response.statusCode = refuse ? (request.url === "/down" ? 400 : 500) : 201;
		if (!refuse) { received.push(JSON.parse(body)); }
		response.end(JSON.stringify(refuse ? { error: "TEST" } : { message: "Success" }));
	});
});
await new Promise((r) => pipe.listen(0, "127.0.0.1", r));
const pipePort = pipe.address().port;

// a plain static server with the study in a subfolder, as on name.github.io/study/
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".mp4": "video/mp4" };
const site = http.createServer((request, response) =>
{
	const { pathname } = new URL(request.url, "http://x");
	const file = path.join(ROOT, decodeURIComponent(pathname.replace(/^\/study/, "")).replace(/\/$/, "/index.html"));
	if (!pathname.startsWith("/study/") || !file.startsWith(ROOT) || !fs.existsSync(file)) { response.statusCode = 404; return response.end(); }
	const size = fs.statSync(file).size;
	const range = /bytes=(\d+)-(\d*)/.exec(request.headers.range || "");
	const start = range ? Number(range[1]) : 0, end = range && range[2] ? Number(range[2]) : size - 1;
	response.writeHead(range ? 206 : 200, {
		"Content-Type": TYPES[path.extname(file)] || "application/octet-stream", "Accept-Ranges": "bytes",
		"Content-Length": end - start + 1, ...(range ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {})
	});
	fs.createReadStream(file, { start, end }).on("error", () => response.destroy()).pipe(response);
});
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const base = `http://localhost:${site.address().port}/study/`;

const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1440,900",
	"--no-first-run", "--autoplay-policy=no-user-gesture-required", "--disable-background-timer-throttling",
	"--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const devtools = await new Promise((resolve) =>
{
	let log = "";
	chrome.stderr.on("data", (d) => { log += d; const m = /ws:\/\/127\.0\.0\.1:(\d+)/.exec(log); if (m) { resolve(m[1]); } });
});

async function open(url)
{
	// each session gets its own window, so that none is treated as a hidden tab
	const version = await (await fetch(`http://127.0.0.1:${devtools}/json/version`)).json();
	const browser = new WebSocket(version.webSocketDebuggerUrl);
	await new Promise((r) => { browser.onopen = r; });
	const target = await new Promise((r) =>
	{
		browser.onmessage = ({ data }) => r(JSON.parse(data).result.targetId);
		browser.send(JSON.stringify({ id: 1, method: "Target.createTarget", params: { url: "about:blank", newWindow: true, width: 1440, height: 900 } }));
	});
	browser.close();
	const ws = new WebSocket(`ws://127.0.0.1:${devtools}/devtools/page/${target}`);
	await new Promise((r) => { ws.onopen = r; });
	let id = 0;
	const waiting = new Map(), errors = [];
	ws.onmessage = ({ data }) =>
	{
		const m = JSON.parse(data);
		if (m.id) { waiting.get(m.id)(m); waiting.delete(m.id); }
		else if (m.method === "Runtime.exceptionThrown") { errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); }
		else if (m.method === "Page.javascriptDialogOpening") { send("Page.handleJavaScriptDialog", { accept: true }); }
	};
	const send = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
	const js = async (expression) =>
	{
		const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
		if (r.result?.exceptionDetails) { throw new Error(expression + ": " + (r.result.exceptionDetails.exception?.description ?? "")); }
		return r.result?.result?.value;
	};
	const until = async (expression, seconds = 30) =>
	{
		for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(50))
		{
			if (await js(expression).catch(() => false)) { return; }
		}
		throw new Error("waited in vain for: " + expression);
	};
	const click = async (x, y) =>
	{
		const [w, h] = await js("[innerWidth, innerHeight]");
		const at = { x: w / 2 + x * h, y: h / 2 - y * h, button: "left", clickCount: 1 };
		await send("Input.dispatchMouseEvent", { ...at, type: "mouseMoved", button: "none" });
		await sleep(40);
		await send("Input.dispatchMouseEvent", { ...at, type: "mousePressed", buttons: 1 });
		await sleep(70);
		await send("Input.dispatchMouseEvent", { ...at, type: "mouseReleased", buttons: 0 });
		await sleep(50);
	};
	const shot = async (name) => fs.writeFileSync(path.join(OUT, name), Buffer.from((await send("Page.captureScreenshot", { format: "jpeg", quality: 80 })).result.data, "base64"));
	await send("Runtime.enable");
	await send("Page.enable");
	await send("Page.navigate", { url });
	return { js, until, click, shot, errors, send };
}

/** Click through one session. `answers` maps a screen to the label to choose; default is the second option. */
async function session(tag, query, { answers = {}, stopAt = "finished", shots = false } = {})
{
	const page = await open(`${base}?windowed&simcam=test_media/simcam.mp4&${query}`);
	const { js, until, click, shot } = page;
	await until(`document.getElementById("agree")`);
	if (shots) { await shot(`${tag}_consent.jpg`); }
	await js(`document.getElementById("agree").click()`);
	await until(`document.getElementById("dialogOK") && !document.getElementById("dialogOK").classList.contains("disabled")`);
	await js(`{ const i = document.getElementById("form-input-0"); if (i) { i.value = "lab01"; } document.getElementById("dialogOK").click(); }`);
	const seen = new Set();
	let wentBack = false;
	for (const limit = Date.now() + 400000; Date.now() < limit;)
	{
		const state = await js(`window.study && { screen: study.screen, buttons: study.buttons.map((b) => [b.label, ...b.pos]) }`);
		if (!state || state.screen === "") { await sleep(50); continue; }
		const { screen, buttons } = state;
		if (shots && !seen.has(screen) && /intro|check|_1$|age_band|slider|exercise|practice|baseline|compliance/.test(screen))
		{
			await sleep((FULL && screen === "exercise") ? 24500 : /^(exercise|practice)$/.test(screen) ? 3700 : 700);
			await shot(`${tag}_${screen}.jpg`);
		}
		seen.add(screen);
		if (screen === stopAt) { break; }
		if (screen.endsWith("stress_slider"))
		{
			await click(screen.startsWith("pre") ? 0.18 : -0.18, -0.02); // 70 before, 30 after
			await until(`study.buttons.length > 0`);
			await click(0, -0.36);
			await until(`study.screen !== ${JSON.stringify(screen)}`);
			continue;
		}
		if (buttons.length === 0) { await sleep(50); continue; }
		if (screen === "pre_rsq_2" && !wentBack) // going back and answering again must not add rows
		{
			wentBack = true;
			const back = buttons.find(([label]) => label === "Back");
			await click(back[1], back[2]);
			await until(`study.screen === "pre_rsq_1"`);
			continue;
		}
		const choices = buttons.filter(([label]) => label !== "Back");
		const wanted = choices.find(([label]) => label === answers[screen]) ?? choices[Math.min(1, choices.length - 1)];
		await click(wanted[1], wanted[2]);
		if (screen !== "camera_intro") { await until(`study.screen !== ${JSON.stringify(screen)}`); }
		else { await until(`study.screen !== "camera_intro"`, 60); }
	}
	return { ...page, seen };
}

/** Save the .zip offered on the last page. */
async function saveZip(page, name)
{
	await page.until(`document.getElementById("download")`);
	const data = await page.js(`fetch(document.getElementById("download").href).then((r) => r.arrayBuffer()).then((b) => { let s = ""; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s); })`);
	fs.mkdirSync(path.join(OUT, name), { recursive: true });
	fs.writeFileSync(path.join(OUT, name, `${name}.zip`), Buffer.from(data, "base64"));
}

const python = (code, ...args) =>
{
	const r = spawnSync("python3", ["-W", "ignore", "-c", code, ...args], { encoding: "utf8", cwd: ROOT, env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } });
	if (r.status !== 0) { throw new Error(r.stderr); }
	return JSON.parse(r.stdout);
};

try
{
	const green = { start_attention_check: "green" };
	console.log("A: Prolific participant, breathing, upload with one failure");
	const a = await session("a", `group=breathing&PROLIFIC_PID=PID123&STUDY_ID=S1&SESSION_ID=X1&code=TEST123&datapipe=http://localhost:${pipePort}/flaky`
		+ (FULL ? "" : "&settle=3&baseline=20&practice=10&exercise=24&post=20"), { answers: green, shots: true });
	check(await a.js(`!document.getElementById("return")`) || received.length === 4, "no way out before the data are saved");
	await a.until(`document.getElementById("return")`, 30);
	await a.shot("a_end.jpg");
	check(await a.js(`document.getElementById("return").href === "https://app.prolific.com/submissions/complete?cc=TEST123"`), "link back to Prolific");
	check(received.length === 4 && received.every((r) => r.experimentID === "test"), `all four files uploaded (${received.map((r) => r.filename)})`);
	fs.mkdirSync(path.join(OUT, "a"), { recursive: true });
	for (const r of received) { fs.writeFileSync(path.join(OUT, "a", r.filename), r.data); }
	await saveZip(a, "a_zip");
	check(a.errors.length === 0, `no script errors ${a.errors}`);

	const result = python(`
import json, pathlib, sys, zipfile, csv, io
sys.path.insert(0, "analysis")
from summarise import sessions, summarise
from nexv import Nexv
nexv = Nexv()
out = []
for d in ("a", "a_zip"):
    name, trials, frames, patches = next(sessions("test_media/out/" + d)); s = summarise(name, trials, frames, patches, nexv)
    out.append({k: (None if v != v else v if isinstance(v, (str, bool)) else float(v)) for k, v in s.items()})
z = zipfile.ZipFile("test_media/out/a_zip/a_zip.zip"); bad = z.testzip()
widths = [len({len(r) for r in csv.reader(io.StringIO(z.read(n).decode()))}) for n in z.namelist()]
call = frames[frames.phase.isin(["baseline", "post"])]
print(json.dumps({"s": out, "bad": bad, "names": z.namelist(), "widths": widths, "columns": list(frames.columns),
  "answers": int((trials.trial_type == "answer").sum()), "unique": int(trials[trials.trial_type == "answer"].groupby(["time","item"]).ngroups),
  "phases": {p: (g.phase_end_ms - g.phase_start_ms).iloc[0] / 1000 for p, g in trials[trials.trial_type == "phase"].groupby("phase")},
  "proc": float(trials.frame_proc_ms.max()), "fps": 1000 / call.t_ms.diff().median(), "events": " ".join(frames.event.dropna()), "pid": [str(x) for x in trials.PROLIFIC_PID.unique()]}))`);
	const s = result.s[0];
	console.log("  ", JSON.stringify(s));
	check(JSON.stringify(result.s[0]).replace(/"file":"[^"]*",/, "") === JSON.stringify(result.s[1]).replace(/"file":"[^"]*",/, ""), "upload and .zip hold the same data");
	check(result.bad === null && result.names.length === 4 && result.widths.every((w) => w === 1), "the .zip is sound, every csv row has the same length");
	check(result.answers === 42 && result.unique === 42, `42 answers, none twice (${result.answers})`);
	check(s.pss10_sum === 18, `PSS-10 scored: all "almost never" = 6x1 + 4x3 = 18 (${s.pss10_sum})`);
	check(Math.abs(s.rsq_mean_pre - 2.8) < 1e-6, `RSQ scored: all "rather not correct" = (6x2 + 4x4)/10 = 2.8 (${s.rsq_mean_pre})`);
	check(Math.abs(s.stress_pre - 70) <= 1 && Math.abs(s.stress_post - 30) <= 1, `slider 70 then 30 (${s.stress_pre}, ${s.stress_post})`);
	check(s.attention_ok === true && s.completed === true && s.group === "breathing", "attention check, completion, group");
	check(result.pid.length === 1 && result.pid[0] === "PID123" && s.participant === "PID123", "Prolific ID on every row");
	const expected = FULL ? { settle: 30, baseline: 60, practice: 20, exercise: 120, post: 60 } : { settle: 3, baseline: 20, practice: 10, exercise: 24, post: 20 };
	check(Object.entries(expected).every(([p, sec]) => Math.abs(result.phases[p] - sec) < 0.1), `durations ${JSON.stringify(result.phases)}`);
	check(result.fps > 28, `${result.fps.toFixed(1)} frames per second`);
	check(Math.abs(s.hr_baseline - 72) <= 2 && Math.abs(s.hr_post - 72) <= 2, `heart rate ${s.hr_baseline.toFixed(1)} and ${s.hr_post.toFixed(1)} BPM (72 expected)`);
	for (const method of ["v4", "v2mixed", "v2mcd"])
	{
		const rates = [s[`hr_${method}_baseline`], s[`hr_${method}_post`]];
		if (rates[0] === undefined) { console.log(`  --   ${method} not run (analysis/paths.json)`); continue; }
		check(rates.every((r) => Math.abs(r - 72) <= 2), `${method}: ${rates.map((r) => r?.toFixed(1))} BPM (72 expected)`);
	}
	if (s.source_v4_baseline) { check(s.source_v4_baseline === "patch" && s.source_v4_post === "patch", "v4 used the 172 patches"); }
	check(result.proc < 25, `${result.proc} ms of work per camera frame (33 available)`);
	check(result.events.includes("breathe_in") && result.events.includes("breathe_out"), "breathing cues logged");
	check(!result.columns.some((c) => /^bs_|stim|jpeg|image/.test(c)), "no expression scores or pictures in the log");

	console.log("B: control, no upload   C: upload always refused   D: stopped with Escape   E: no consent");
	const short = "settle=1&baseline=2&practice=2&exercise=4&post=2";
	const [b, c, d, e] = await Promise.all([
		session("b", `group=control&datapipe=none&${short}`, { answers: green, shots: true }),
		session("c", `group=control&PROLIFIC_PID=P2&datapipe=http://localhost:${pipePort}/down&${short}`, { answers: green }),
		session("d", `group=control&PROLIFIC_PID=P3&datapipe=http://localhost:${pipePort}/ok&settle=1&baseline=60`, { answers: green, stopAt: "baseline" }),
		open(`${base}?PROLIFIC_PID=P4`)
	]);
	await saveZip(b, "b");
	check(await b.js(`!document.getElementById("return") && /download/.test(document.getElementById("status").textContent)`), "B: asked to download the .zip first");
	await b.js(`document.getElementById("download").click()`);
	await b.until(`document.getElementById("return")`);
	check(true, "B: released after the download");
	await c.until(`document.getElementById("again")`, 40);
	check(await c.js(`!document.getElementById("return")`), "C: not released after a failed upload");
	await c.js(`document.getElementById("again").click()`);
	await c.until(`/download/.test(document.getElementById("status").textContent)`, 40);
	check(true, "C: offered the .zip after the second failure");
	for (const type of ["keyDown", "keyUp"]) { await d.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); }
	await d.until(`document.body.textContent.includes("You have stopped the study")`);
	await sleep(1500);
	check(received.length === 4 && await d.js(`!document.getElementById("download")`), "D: Escape stops the study, nothing is uploaded or offered");
	check(await d.js(`!study.capture._running`), "D: camera loop stopped");
	await e.until(`document.getElementById("disagree")`);
	await e.js(`document.getElementById("disagree").click()`);
	check(await e.js(`document.body.textContent.includes("Nothing was recorded") && typeof study === "undefined"`), "E: without consent nothing starts");
	const { noConsent } = await e.js(`import("./js/config.js").then((m) => m.CONFIG.prolific)`);
	check(!noConsent || await e.js(`document.querySelector("#page a").href.endsWith("cc=${noConsent}")`), "E: link back to Prolific with the no-consent code");
	for (const [name, p] of Object.entries({ b, c, d, e })) { check(p.errors.length === 0, `${name.toUpperCase()}: no script errors ${p.errors}`); }
}
catch (error)
{
	problems.push(String(error.stack));
}
finally
{
	const closed = new Promise((r) => chrome.on("exit", r));
	chrome.kill();
	await closed;
	site.close(); site.closeAllConnections();
	pipe.close(); pipe.closeAllConnections();
	fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
console.log(problems.length === 0 ? "\nPASS" : "\nFAIL:\n  " + problems.join("\n  "));
process.exitCode = problems.length === 0 ? 0 : 1;
