/**
 * The two ordinary web pages around the PsychoJS part: consent before it, results and the way back
 * to Prolific after it.
 */
import { CONFIG, PROLIFIC_PID } from "./config.js";
import { makeZip, uploadAll } from "./results.js";

function page()
{
	document.getElementById("page")?.remove();
	const main = document.createElement("main");
	main.id = "page";
	document.body.appendChild(main);
	return main;
}

function add(parent, tag, text = "", properties = {})
{
	const element = document.createElement(tag);
	element.textContent = text;
	Object.assign(element, properties);
	parent.appendChild(element);
	return element;
}

/** The address that closes a Prolific submission with this completion code. */
const prolificLink = (code) => `https://app.prolific.com/submissions/complete?cc=${encodeURIComponent(code)}`;

/** Show a closing message, with a link back to Prolific if there is a code for it. */
function dismiss(text, code)
{
	const main = page();
	add(main, "p", text);
	if (code)
	{
		add(main, "a", "Return to Prolific", { href: prolificLink(code), className: "button" });
	}
	else if (PROLIFIC_PID)
	{
		add(main, "p", "Please return your submission on Prolific.");
	}
}

/** The participant stopped early: that withdraws consent, so nothing is kept. */
export function stopped()
{
	dismiss("You have stopped the study. Your answers and measurements were not saved.", "");
}

export function cannotTakePart(text)
{
	dismiss(text, CONFIG.prolific.cannotTakePart);
}

/** Check the device and ask for consent. Resolves to true if the study can start. */
export async function welcome()
{
	const mobile = navigator.userAgentData?.mobile || /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
	if (mobile || typeof MediaStreamTrackProcessor !== "function" || !navigator.mediaDevices?.getUserMedia)
	{
		cannotTakePart("This study needs Google Chrome or Microsoft Edge on a laptop or desktop computer with a camera. "
			+ "If you have one, open the same link there. Otherwise you cannot take part this time.");
		return false;
	}

	const response = await fetch("consent.html", { cache: "no-cache" });
	if (!response.ok)
	{
		throw new Error("consent.html could not be loaded");
	}
	const main = page();
	const text = document.createElement("div");
	text.innerHTML = await response.text();
	main.appendChild(text);

	return new Promise((resolve) =>
	{
		const row = add(main, "div", "", { className: "row" });
		add(row, "button", "I agree to take part", { id: "agree" }).addEventListener("click", () =>
		{
			main.remove();
			resolve(true);
		});
		add(row, "button", "I do not want to take part", { id: "disagree", className: "quiet" }).addEventListener("click", () =>
		{
			dismiss("Thank you. Nothing was recorded.", CONFIG.prolific.noConsent);
			resolve(false);
		});
	});
}

const DEBRIEF = "This study looks at whether two minutes of guided slow breathing change heart rate and how stressed "
	+ "people feel. Some participants breathed along with a flower that opened and closed, and others watched the same flower turn. "
	+ "Your heart rate was estimated from tiny colour changes in your skin. No picture or video of you was stored.";

/**
 * Last page: upload (if set up), offer the .zip, and give the way back to Prolific once the data are safe.
 *
 * @param {string} base - file name without extension
 * @param {Array<{name: string, text: string}>} files
 */
export async function finish(base, files)
{
	const { dataPipeId, uploadPageUrl } = CONFIG.results;
	const main = page();
	const unload = (event) => event.preventDefault();
	window.addEventListener("beforeunload", unload);

	add(main, "h1", "Thank you!");
	const status = add(main, "p", "Preparing your results, please keep this page open...", { id: "status" });
	const actions = add(main, "div", "", { className: "row" });

	const zip = await makeZip(files);
	const download = add(actions, "a", "Download my results (.zip)", {
		id: "download", href: URL.createObjectURL(zip), download: `${base}.zip`, className: "button quiet"
	});

	let released = false;
	const release = () =>
	{
		if (released)
		{
			return;
		}
		released = true;
		window.removeEventListener("beforeunload", unload);
		const code = CONFIG.prolific.complete;
		if (code)
		{
			add(actions, "a", "Finish and return to Prolific", { id: "return", href: prolificLink(code), className: "button" });
			add(main, "p", `If the button does not work, enter this completion code on Prolific: ${code}`);
		}
		else
		{
			add(main, "p", "You can now close this page.", { id: "return" });
		}
	};

	// the participant sends the .zip (no automatic upload, or it failed)
	const byHand = () =>
	{
		download.classList.remove("quiet");
		let steps = "Please download your results with the button below";
		if (uploadPageUrl)
		{
			steps += ", then upload the .zip file on the page that opens with the second button";
			const upload = add(actions, "a", "Open the upload page", {
				id: "upload", href: uploadPageUrl, target: "_blank", rel: "noopener", className: "button"
			});
			upload.addEventListener("click", release);
		}
		else
		{
			steps += " and send the .zip file to the researcher";
			download.addEventListener("click", release);
		}
		return steps + ".";
	};

	const box = add(main, "section");
	add(box, "h2", "What this study was about");
	add(box, "p", DEBRIEF);

	if (!dataPipeId)
	{
		status.textContent = byHand();
		return;
	}

	const upload = async (secondRound) =>
	{
		status.textContent = "Saving your results, please keep this page open...";
		try
		{
			await uploadAll(files, CONFIG.results);
			status.textContent = "Your results have been saved.";
			release();
		}
		catch (error)
		{
			console.error("upload failed", error);
			if (secondRound)
			{
				status.textContent = "Your results could still not be saved online. " + byHand();
				return;
			}
			status.textContent = "Your results could not be saved. Please check your internet connection and try again.";
			const again = add(actions, "button", "Try again", { id: "again" });
			again.addEventListener("click", () => { again.remove(); upload(true); });
		}
	};
	await upload(false);
}
