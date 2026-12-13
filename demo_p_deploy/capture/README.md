# demo_p capture tools

Scripts for the Field Inventory (demo_p) user guide deck and demo video:

| Script | What it does |
|---|---|
| `phone.js` | Android emulator via adb: screenshots, passive auto-capture, screen recording, UI text dump, taps/typing, clean status bar |
| `desktop.js` | Lightning screenshots with Playwright: admin login, optional Login-As, element boxes for slide callouts |
| `tts.js` | Narration MP3/WAV from Microsoft Edge "Read aloud" neural voices, with durations |
| `common.js` | Shared paths (all overridable by environment variables) |

All three tools are read-only towards Salesforce. They never print or save session ids or tokens.

## Setup

1. Node 18 or newer. In this folder run `npm install`. It installs `playwright-core` and `msedge-tts` and no browser download, because Chrome or Edge is used.
2. Salesforce CLI (`sf`) authenticated to the org alias `Demo`. The CLI user is the admin.
3. adb and ffmpeg. The defaults are below; override them with environment variables if needed.

| Variable | Default | Meaning |
|---|---|---|
| `ADB_PATH` | `%LOCALAPPDATA%\Programs\Android\platform-tools\adb.exe` | adb binary |
| `ADB_HOST` / `ADB_PORT` | `10.101.202.80` / `5037` | remote adb server (the emulator laptop). Set `ADB_HOST=` (empty) for a local adb server. |
| `ADB_SERIAL` | `emulator-5556` | device |
| `PHONE_REC_SIZE` | `1088x2432` | screenrecord size (see Limits) |
| `FFMPEG_DIR` | `%LOCALAPPDATA%\Programs\ffmpeg` | folder with `ffmpeg.exe` and `ffprobe.exe` |
| `SF_ORG` / `SF_APP` | `Demo` / `demo_p_Field_Inventory` | org alias and Lightning app |
| `TTS_VOICE` | `en-US-AndrewMultilingualNeural` | default narration voice |
| `CAPTURE_OUT` | `./out` | output root |

Outputs go to `out/phone/`, `out/desktop/` and `out/tts/`. `out/`, `tmp/` and `node_modules/` are git-ignored.

## phone.js

Run `node phone.js help` for the full list.

```
node phone.js info                                   # device, screen size, focused app
node phone.js shot P01_accounts                      # -> out/phone/P01_accounts.png (1280x2856)
node phone.js dump [--save name]                     # visible text/content-desc + bounds; "tap" = inside a clickable, "web" = inside a WebView
node phone.js tapText "Accounts Tab"                 # exact text or content-desc; prefers clickable matches
node phone.js tapText "Lot LMC2402" --contains       # substring match; --nth N / --last when there are several
node phone.js waitText "My Delivery" 20              # contains-match; --exact; --gone waits for it to disappear
node phone.js type "SNCOIL0001" --clear              # types into the focused field, then checks the field's text
node phone.js clear                                  # empties the focused field
node phone.js key BACK|ENTER|HOME|TAB|DEL|<keycode>
node phone.js scrollDown [n] | scrollUp [n] | swipe x1 y1 x2 y2 [ms] | tap x y
node phone.js record V03_scan 90 [--cfr]             # screenrecord -> out/phone/V03_scan.mp4 (+ _cfr.mp4 at 30 fps)
node phone.js recordStop                             # stop a running record early (from another terminal)
node phone.js demo on | off                          # status bar: 9:41, full battery, wifi only, no notification icons
node phone.js launch                                 # bring the Salesforce app to the front
node phone.js run steps.txt                          # one command per line, plus: sleep <s> | recordStart <name> [max] | recordStop
```

Tips:
- Bottom-nav tabs have content-desc labels (`Accounts Tab`, `Visits Tab`, `My Inventory Tab`). Use them, because the page title often repeats the tab's text. The Menu tab has no content-desc, so use `tapText "Menu" --last`. Tapping Menu again from a Menu item goes back to the Menu list.
- An item partly hidden behind the bottom bar should be scrolled into view (`scrollDown`) before you tap it, so that the tap can't land on the item above it.

### Passive capture while a person drives the phone

```
node phone.js autocap run1 [1.5]          # -> out/phone/run1/0001_18-52-03.png ... + index.csv
                                          #    stop: Ctrl+C, or create out/phone/run1/STOP
node phone.js pick run1 12 P05_ess_lines  # copy frame 12 -> out/phone/P05_ess_lines.png
node phone.js pick run1 picks.txt         # many: lines "12 P05_ess_lines" (seq number or file name)
```

How it works:
- It takes a screencap every interval and saves it only when the screen changed. It decodes the PNG, builds a 16 px luminance grid and ignores the status bar, so a clock tick is not a change.
- A frame is compared with the last 3 saved frames, so a blinking text cursor doesn't keep adding frames. The flip side: going back to a screen saved within the last 3 frames (A, B, A) doesn't save it again.
- adb errors are retried with back-off.
- Running it again on the same folder continues the numbering. `index.csv` has `seq,local_time,file,changed_cells`; the time uses the same local clock as the file names.

Measured results:
- Live on the device, an idle screen gave 1 frame in 30 s, across a clock-minute change.
- Offline, on saved screenshots: different screens differ in thousands of grid cells, and a status-bar-only change (demo mode) gives 0.
- Each check takes about 0.1 s plus the screencap.

### Phone findings (emulator, Android 15, Salesforce app)

- **uiautomator and LWC.** The Salesforce LWC tabs are WebViews (My Delivery, My Inventory, Hospital Inventory, the FIM Hospitals list view), and their text is exposed well as TextView/View/Button nodes with bounds, so `tapText`/`waitText` work. Container rows join their children's text without spaces (`"DP-GS8FGuide Sheath 8F× 2"`, `"Lot LMC2402 · EXP Jan 24, 20272"`), so use `--contains` or the inner element's own text. A WebView often exposes the same label twice (container and text) at the same spot; `tapText` de-duplicates those. Native screens (Accounts/Visits home, Menu) expose resource ids too.
- **First load of an LWC tab** can show "Hmm, something isn't right … Try Again". `tapText "Try Again"` reloads it (it's just a refresh).
- **Typing.** `input text` goes to the focused field. Spaces become `%s`, the text is quoted for the device shell, and only printable ASCII works. `type` sends 8-character chunks, then reads the field back. If a WebView dropped keys, it clears the field and types one character at a time, then fails loudly if the field still differs. `type` never presses Enter: the ESS manual-add field submits on Enter, so send `key ENTER` only when you mean it. An empty field reports its placeholder as text (this uiautomator build has no `hint` attribute). `clear` handles that.
  - Verified in the Accounts search box (native): `LMC2402`, `SNCOIL0001`, `Tara Mendez`, `0123456789`, `Lakeside Med's`.
  - **Not yet verified in an LWC field**, for example the ESS manual-add "lot / serial" box: the phone was handed to the user before that test. The check depends on uiautomator marking the inner input as focused. If it marks only the WebView, `type` would clear, retype and report a false failure. Until someone checks on the device, use `type "..." --noverify` in LWC fields and confirm with a `shot`.
- **Gboard stylus sheet.** The emulator's touchscreen reports a STYLUS source, so Gboard may show a one-time "Try out your stylus" sheet, or a small floating stylus toolbar, when a field gets focus. That sheet is an IME window that uiautomator can't see, and it swallowed the first typed text. Dismiss it with its Cancel button (`tap` by coordinates) or `key BACK`, then type again. On the emulator laptop you can turn it off in Gboard settings › Write with stylus.
- **Status bar demo mode works** on this emulator: `sysui_demo_allowed` plus `com.android.systemui.demo` broadcasts. The mobile-signal icon showed as a faded "3G" in demo mode, so `demo on` hides it and shows wifi only. `demo off` restores the real bar and sets `sysui_demo_allowed` back to 0.

## desktop.js

```
node desktop.js shot --url "/lightning/o/Account/list?filterName=demo_p_FIM_Hospitals" --name D01_fim_hospitals \
     [--as admin|jordan|dana|tara|"Full Name"] [--scale 2] [--wait-text "FIM Hospitals"] \
     [--box "title=text:FIM Hospitals"] [--box "new=role:button:New"] [--box "grid=css:table[role=grid]"] \
     [--clip "css:records-record-layout-section"] [--full] [--debug-boxes] [--inspect "Some text"] [--headed]
node desktop.js plan shots_jordan.json     # many shots in one login session (format in the script header)
```

- **Login.** It logs in as the admin through a single-use frontdoor URL from `sf org open --url-only`. For `--as` it then uses Setup Login-As (`servlet.su`), and logs that session out at the end. Before the first screenshot it checks `CurrentUser.Id` against the expected user.
- **URLs.** A `/lightning/...` path is opened inside the Field Inventory app (`/lightning/app/<appId>/...`). Full URLs and `/lightning/setup/...` are opened as given.
- **Viewport and scale.** The viewport is 1920×1080. `--scale 2` gives a 3840×2160 PNG for crisp deck images.
- **Settling.** Before a shot it waits for the network to go quiet, for no visible spinner or placeholder over 3 checks, and for a DOM-quiet window.
- **Hidden overlays.** The Login-As banner and in-app prompts (such as "Go Mobile / Take This Page Anywhere") are hidden with CSS. That is visual only: nothing is dismissed or saved. Use `--keep-banner` to show them.
- **Boxes for callouts.** `out/desktop/<name>.boxes.json` lists each box as `css` (CSS px in the viewport, or relative to the clip) and `px` (PNG px = css × scale). Boxes come from Playwright locators filtered to visible elements, because Lightning keeps hidden copies. `--debug-boxes` writes `<name>_boxes.png` with red outlines. `--inspect "text"` logs the element chain around some text, to help write a selector.
- **Read-only.** Plan `steps` can `click` (tabs and links), `waitText`, `scrollTo` and `sleep`. Clicks on labels that look like actions (Save, Submit, New, Edit, Delete, Approve, Add, Close …) or on submit buttons are refused.
- **Id cache.** Non-secret Ids (app, org, users) are cached in `out/desktop/.ids.json`. Delete that file after a sandbox refresh.
- **Logs.** Each run writes `out/desktop/<name>.log`, with URLs redacted.

Findings:
- **"All ESS" list view.** Jordan (Back Office) can't see it ("The requested resource does not exist"). Use a list view shared with them, for example `demo_p_ESS_Submitted` (proof shot) or `demo_p_ESS_Awaiting_Approval`.
- **Speed.** A run takes about 1–3 minutes: sf CLI calls plus Lightning first load. Put several shots in one plan to share the login.
- **Login-As side effect.** Pages opened as another user show up in that user's recently viewed items, as with any Login-As. Nothing else changes. Avoid `--as tara` while Tara's phone session is being recorded, because her recent lists could change on screen.
- **Tested paths.** Tested: admin and Jordan, list views, a record page, a custom `/lightning/n/` tab, `clip`, a navigation `click` step and the click guard. Not yet tested: Login-As as Dana or Tara.

## tts.js

```
node tts.js compare "Tara scans the products used in surgery; each line shows the trunk it came from."
node tts.js synth narration.txt [--voice en-US-AvaMultilingualNeural] [--rate -5%] [--wav] [--force]
node tts.js voices --lang en-US
```

**Input formats.**
- `.txt`: one line per clip, optionally `id | text`. Lines starting with `#` are skipped.
- `.json`: `["text", …]`, or `[{ "id", "text", "voice", "rate" }]`, or `{ "voice", "rate", "lines": [...] }`.

**Output.** `out/tts/<input name>/<id>.mp3` (24 kHz mono, 96 kbps); `--wav` adds 48 kHz stereo WAV for the video editor. `manifest.json` lists each line's duration (from ffprobe) and the total. Unchanged lines are reused; `--force` regenerates them.

**Service.** It uses the Edge "Read aloud" endpoint through `msedge-tts`, with no key and no account. Only the narration text is sent.

Sample line (`out/tts/samples/`):

| Voice | Duration | Pace | Pause at the semicolon |
|---|---|---|---|
| en-US-AriaNeural | 5.74 s | 157 wpm | 0.33 s |
| en-US-GuyNeural | 5.28 s | 170 wpm | 0.21 s |
| en-US-JennyNeural | 5.35 s | 168 wpm | 0.22 s |
| en-US-AvaMultilingualNeural | 5.09 s | 177 wpm | 0.55 s |
| **en-US-AndrewMultilingualNeural** (default) | 5.45 s | 165 wpm | 0.49 s |

The default is Andrew Multilingual: a newer conversational voice with a natural pause at punctuation and an easy pace. For a female voice, use Ava Multilingual with `--rate -5%`. These numbers are measured, not heard, so audition the five sample files before recording the whole script.

## Limits

- **`screenrecord`.**
  - **No audio**, and **180 s maximum** per clip. Record each scene separately and join the clips in the editor.
  - **Size.** The emulator's H.264 encoder rejects the native 1280×2856. Without `--size` it would fall back to a pillarboxed 720×1280. The default `1088x2432` is the largest size that worked and keeps the aspect ratio.
  - **Frame rate.** Frames are written only when the screen changes, at about 15–20 fps during motion over the remote adb link. Use `--cfr` for a constant 30 fps copy if the editor needs one.
  - **Pull.** `adb pull` works through the remote adb server (`-H`), and the device copy is deleted after the pull.
- **Barcode camera.** The emulator camera can't scan a real barcode, so in the demo products are entered with **Add** (by lot or serial number).
- **Phone use during a live run.** When a person is driving the emulator, use only `shot`, `autocap` and `record`. They read the screen and never send input.
