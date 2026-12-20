# Stress, webcam heart rate and two minutes of guided breathing

A PsychoJS (2026.1.0) study for remote participants (Prolific). It is a static web page, so it runs from
github.io. Heart rate is calculated offline with up to four estimators from the same recording (see Analysis).

| Part | Length |
|---|---|
| Device check, consent | |
| Background questions (8), PSS-10 | |
| Stress slider 0-100, Relaxation State Questionnaire (RSQ) | |
| Camera check: distance, even light, speed; after 20 s people can continue anyway (`camera_check` in the data) | |
| Settle (not analysed) | 30 s |
| **Baseline heart rate** | 60 s |
| Practice: two breaths (control: watching) | 20 s |
| **Breathing flower** (opens 4 s, closes 6 s) or **control** (same flower turning slowly, normal breathing); random, 50:50 | 120 s |
| **Post heart rate**, then the camera is turned off | 60 s |
| Stress slider, RSQ, 2 follow-up questions, debriefing | |

About 12 minutes (5 of them timed; the rest is an estimate, check it in a pilot). **No picture, video, sound or facial-expression score is stored or sent**; the page contains no
code to do so. Saved per camera frame: the mean colours of small areas of skin (3 regions, 32 tiles and, in the two
measurements, 172 patches) and of the picture's corners, head position, time.

## Before collecting data

1. Check `consent.html` against your approved consent form. It does not yet say who runs the study, how to contact
   them, where the data are stored and for how long, or how to ask for deletion.
2. Request permission for the PSS-10 (free of charge) at https://eprovide.mapi-trust.org. The RSQ is CC BY 4.0;
   its English wording is the authors' translation, validated with German-speaking samples only.
3. Ask Prolific support whether webcam heart rate needs their approval. No explicit rule was found.
4. Set up saving (below) and fill in `js/config.js`: `results` and `prolific`.
5. Pilot with a few people, including a real camera: compare with a pulse oximeter or a counted pulse.
6. Fix exclusion rules in advance, e.g. failed attention check, `face_found` < 0.9, a lower limit for `snr_*`.

## Run it on this computer

```bash
python3 tools/serve.py        # open http://localhost:8080/index.html in Chrome or Edge
```

Useful while trying it out (localhost only): `?windowed&settle=3&baseline=15&practice=10&exercise=20&post=15&group=breathing`.
Finished sessions are uploaded from here too; add `&datapipe=none` to prevent that.

## Publish on github.io

Create a repository, push the contents of **this folder** to it, then choose Settings > Pages > Deploy from a branch.
The address is `https://NAME.github.io/REPOSITORY/`. `test_media/` is git-ignored and must stay out (it
links to a video of a real person). Everything else becomes public, so never put result files here.

In Prolific, use this study address, with "URL parameters" turned on:

    https://NAME.github.io/REPOSITORY/?PROLIFIC_PID={{%PROLIFIC_PID%}}&STUDY_ID={{%STUDY_ID%}}&SESSION_ID={{%SESSION_ID%}}

Put the completion codes of your study in `js/config.js` under `prolific`: one for finished, and, as extra completion
paths, one for "did not consent" and one for "cannot take part". They are visible to anyone who reads the page's code, so check that a data file exists before approving a submission.

Then check the whole chain. This sends one small test file to your DataPipe experiment:

```bash
node tools/check_setup.mjs https://NAME.github.io/REPOSITORY/
```

## Getting the data

github.io cannot receive files. Two ways, which work together:

- **Automatic (recommended): DataPipe.** Make an account at https://pipe.jspsych.org, connect Google Drive, Dataverse
  or Zenodo (OSF is no longer supported) under Account Settings > Storage Providers, click New Experiment, and
  switch on "Accept new data". The default validation settings fit. If you set a session limit, allow **four** per
  participant (four files each, about 9 MB together). Put the experiment ID in `results.dataPipeId`. Participants get the way back to Prolific only
  once all files are saved. Someone who stops early (Escape) withdraws: nothing is uploaded. If uploading fails twice, they are asked to download the .zip instead.
- **By hand: the .zip.** The last page always offers `..._stress_rppg_....zip`. Without DataPipe, participants are asked to
  download it and, if `results.uploadPageUrl` is set, to upload it on that page (e.g. a university file drop).
  The page cannot check that they really did. Avoid upload pages that ask for a name, email or sign-in.

## Files

- `..._trials.csv`: one row per event. `trial_type` is `answer` (with `time`, `scale`, `item`, `response`, `score`, `rt_s`; reverse
  scoring already applied), `session` (camera and browser), `phase` (start, end, `face_found`, `left_tab`) or `end`.
- `..._frames.csv`: one row per camera frame; `phase` says which part it belongs to. `v2_tiles` is the input of Edge Pulse V2.
- `..._patches_baseline.csv`, `..._patches_post.csv`: the input of `rppg_hrv_core_v4.py`, matched by `frame`.

## Analysis

```bash
python3 analysis/summarise.py DATA_FOLDER --out summary.csv   # one row per participant; reads .zip or .csv files
python3 analysis/rppg_pos.py SOMEONE_frames.csv --plot hr.png # heart rate over time for one person
```

`pss10_sum` is 0-40. `rsq_mean_*` is the mean of the 10 items (1-5, higher = more relaxed). `hr_*` is the median heart rate
for each estimator:

| Column | Method |
|---|---|
| `hr_*` | POS on three skin regions, `analysis/rppg_pos.py` (as in Single_Blind_FER) |
| `hr_v4_*` | NEXV `rppg_hrv_core_v4.py`: 172 weighted patches, wavelet beat detection (baseline and post only) |
| `hr_v2mixed_*`, `hr_v2mcd_*` | NEXV Edge Pulse V2, a small neural network, in both trained versions |
| `flag_*` | problems found: slow camera, camera gap over 0.3 s, face lost, estimators more than 5 BPM apart, tab left |
| `hr_spread_*` | highest minus lowest of these; large = do not trust |

Choose the estimator for the main analysis **before** looking at the results and report the others as a check; picking
the one that "works" afterwards invalidates the test.

`rmssd_v4_*` and `sdnn_v4_*` are exploratory only. With a perfectly regular simulated pulse, where RMSSD should be about 0, v4
gave 19-22 ms; the V2 documentation also calls its beat timing and variability unreliable.

The NEXV methods run from their original, unchanged files on your computer, located by `analysis/paths.json` (git-ignored;
format in `analysis/nexv.py`). Needs Python with numpy, scipy, pandas, opencv-python, PyWavelets, and a C compiler.
Without `paths.json` only POS is calculated. Their code and pulse models are **not** published with the page. What is published
from them: the list of patch positions (`js/patches.js`) and the V2 face tracker (`js/v2Track.js`); check with their authors
that this is fine.

## Tested

`node tools/dev/run_test.mjs` (or `--full` for the real durations) clicks through the study in headless Chrome with a simulated
camera and must end with `PASS`. It covers both groups, scoring, the .zip, upload with retry and failure, stopping
early, refusing consent, and all heart-rate estimators (72 BPM expected from each). **Not tested:** a real camera or a moving face, the real DataPipe service, github.io itself.

The group is drawn at random for each person, so group sizes can differ somewhat.

## Credits

PsychoJS (MIT), MediaPipe (Apache 2.0). RSQ: Steghaus & Poth (2022), https://doi.org/10.1038/s41598-022-20524-w.
PSS: Cohen, Kamarck & Mermelstein (1983); Cohen & Williamson (1988). POS: Wang et al. (2017), IEEE TBME 64(7).
V2 face tracker: trained on MCD-rPPG, Egorov et al. (2025), https://doi.org/10.1145/3746027.3758255, CC BY 4.0.
