// Checks js/config.js before recruiting (needs node >= 22):
//
//   node tools/check_setup.mjs [https://NAME.github.io/REPOSITORY/]
//
// Sends one small file, setup_check_<time>.csv, to your DataPipe experiment; delete it afterwards.
globalThis.window = { location: { search: "", hostname: "" } };
const { CONFIG } = await import("../js/config.js");
let problems = 0;
const report = (ok, text) => { console.log(`${ok ? "ok     " : "MISSING"} ${text}`); problems += ok ? 0 : 1; };

const { dataPipeId, dataPipeUrl, uploadPageUrl } = CONFIG.results;
if (dataPipeId)
{
	const filename = `setup_check_${Date.now()}.csv`;
	const response = await fetch(dataPipeUrl, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ experimentID: dataPipeId, filename, data: "trial_type,note\nsetup_check,delete me\n" })
	});
	report(response.ok, `DataPipe answered ${response.status} ${await response.text()}`);
	if (response.ok) { console.log(`        now look for ${filename} in your storage`); }
}
else
{
	report(Boolean(uploadPageUrl), uploadPageUrl ? "no DataPipe; participants upload the .zip by hand" : "results.dataPipeId is empty: nothing is uploaded");
}
for (const [name, code] of Object.entries(CONFIG.prolific))
{
	report(/^[A-Za-z0-9_-]+$/.test(code), `prolific.${name}${code ? ` = ${code}` : " is empty"}`);
}

const site = process.argv[2];
if (site)
{
	const base = site.replace(/(index\.html)?(\?.*)?$/, "").replace(/\/?$/, "/");
	for (const file of ["", "consent.html", "stress_rppg.js", "js/config.js", "lib/mediapipe/vision_bundle.js",
		"lib/mediapipe/wasm/vision_wasm_internal.wasm", "resources/models/face_landmarker.task"])
	{
		const response = await fetch(base + file).catch((error) => ({ ok: false, status: error.message }));
		report(response.ok, `${base}${file} (${response.status})`);
		if (file === "js/config.js" && response.ok)
		{
			report((await response.text()).includes(`dataPipeId: "${dataPipeId}"`), "the published config.js has the same DataPipe ID as this folder");
		}
	}
	console.log(`\nStudy address for Prolific:\n${base}?PROLIFIC_PID={{%PROLIFIC_PID%}}&STUDY_ID={{%STUDY_ID%}}&SESSION_ID={{%SESSION_ID%}}`);
}
console.log(problems ? `\n${problems} thing(s) to fix` : "\nAll set");
process.exitCode = problems ? 1 : 0;
