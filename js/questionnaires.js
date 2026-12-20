/**
 * Questionnaires. Each is shown one question at a time; every answer becomes one row of the trial file.
 *
 *   options   answer labels, left to right (or top to bottom with layout "list")
 *   first     score of the first option; the following ones count up from there (omit = no score)
 *   reverse   ids of reverse-scored items; the "score" column is already reversed for them
 */

/**
 * Perceived Stress Scale, 10 items. Cohen, Kamarck & Mermelstein (1983); Cohen & Williamson (1988).
 * Wording and scoring: https://www.cmu.edu/dietrich/psychology/stress-immunity-disease-lab/scales/
 * Permission is requested, free of charge, at https://eprovide.mapi-trust.org
 */
export const PSS10 = {
	scale: "PSS10",
	intro: "The next questions ask about your feelings and thoughts during the LAST MONTH.\n\n"
		+ "For each one, choose how often you felt or thought a certain way.",
	options: ["never", "almost never", "sometimes", "fairly often", "very often"],
	first: 0,
	reverse: ["pss_4", "pss_5", "pss_7", "pss_8"],
	items: [
		["pss_1", "In the last month, how often have you been upset because of something that happened unexpectedly?"],
		["pss_2", "In the last month, how often have you felt that you were unable to control the important things in your life?"],
		["pss_3", "In the last month, how often have you felt nervous and \"stressed\"?"],
		["pss_4", "In the last month, how often have you felt confident about your ability to handle your personal problems?"],
		["pss_5", "In the last month, how often have you felt that things were going your way?"],
		["pss_6", "In the last month, how often have you found that you could not cope with all the things that you had to do?"],
		["pss_7", "In the last month, how often have you been able to control irritations in your life?"],
		["pss_8", "In the last month, how often have you felt that you were on top of things?"],
		["pss_9", "In the last month, how often have you been angered because of things that were outside of your control?"],
		["pss_10", "In the last month, how often have you felt difficulties were piling up so high that you could not overcome them?"]
	]
};

/**
 * Relaxation State Questionnaire. Steghaus & Poth (2022), Scientific Reports 12:16341,
 * https://doi.org/10.1038/s41598-022-20524-w, CC BY 4.0. English wording from the paper's Table 1;
 * the validation samples answered in German.
 */
export const RSQ = {
	scale: "RSQ",
	intro: "The next statements are about how you feel RIGHT NOW.\n\n"
		+ "For each one, choose the answer that fits best. There are no right or wrong answers, "
		+ "and you do not need to think long about any of them.",
	options: ["not correct at all", "rather not correct", "neither nor", "rather correct", "entirely correct"],
	first: 1,
	reverse: ["rsq_1", "rsq_2", "rsq_3", "rsq_10"],
	items: [
		["rsq_1", "My breathing is faster than usual."],
		["rsq_2", "My heart is beating faster than usual."],
		["rsq_3", "My muscles feel tense and cramped (clenched fist and/or jaw; furrowed brow)."],
		["rsq_4", "My muscles feel relaxed."],
		["rsq_5", "My muscles feel loose."],
		["rsq_6", "I'm feeling very relaxed."],
		["rsq_7", "Right now, I am completely calm."],
		["rsq_8", "I'm feeling sleepy and tired."],
		["rsq_9", "I'm about to doze off."],
		["rsq_10", "I'm feeling refreshed and awake."]
	]
};

/** Things that change heart rate, meditation experience, and one attention check. */
export const BACKGROUND = {
	scale: "background",
	intro: "First, a few short questions about you.\n\nSome of them are about things that affect heart rate. "
		+ "You can always choose \"prefer not to say\".",
	layout: "list",
	items: [
		["age_band", "How old are you?", ["18-24", "25-34", "35-44", "45-54", "55-64", "65 or older", "prefer not to say"]],
		["sex", "What is your sex?", ["female", "male", "other", "prefer not to say"]],
		["caffeine_2h", "Have you had coffee, tea, cola or an energy drink in the last 2 hours?", ["yes", "no", "prefer not to say"]],
		["nicotine_2h", "Have you smoked, vaped or used nicotine in the last 2 hours?", ["yes", "no", "prefer not to say"]],
		["exercise_2h", "Have you done physical exercise in the last 2 hours?", ["yes", "no", "prefer not to say"]],
		["heart_factor", "Do you take medicine, or have a health condition, that affects your heart rate?", ["yes", "no", "not sure", "prefer not to say"]],
		["attention_check", "This question checks that the page is being read. Please choose \"green\".", ["blue", "red", "green", "yellow"]],
		["meditation_exp", "How often do you meditate or do breathing exercises?", ["never", "a few times in my life", "monthly", "weekly", "daily"]]
	]
};

/** After the second measurement. Worded so that it fits both groups. */
export const FOLLOW_UP = {
	scale: "follow_up",
	layout: "list",
	items: [
		["compliance", "How well could you follow the instructions during the one-minute exercise?\n(Your answer does not affect your payment.)",
			["not at all", "a little", "about half of the time", "most of the time", "all of the time"]],
		["disturbed", "Were you disturbed at any point since the camera was turned on?", ["no", "yes, briefly", "yes, for a longer time"]]
	]
};

export const STRESS_SLIDER = {
	question: "How stressed do you feel right now?",
	left: "not at all stressed",
	right: "extremely stressed"
};
