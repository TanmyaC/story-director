---
name: animal-facts-for-kids
description: "Make calm, fact-checked 3-4 minute animal-fact episodes for 2-5 year olds (English or Hindi) in the fixed 'Ollie's Animal Friends' template: host owl, one animal, 4 facts, call-and-response pauses, counting, a chant, recap. Use when asked for a new animal episode, a Hindi version, or changes to this channel's template."
---

# Ollie's Animal Friends: episode template

One episode = one JSON file in `episodes/`. The renderer reads nothing else.
Never change the look, host, structure or pacing per episode; only the animal and its facts change.

## Make a new episode

1. **Pick the animal.** Prefer animals toddlers already know first (cow, dog, cat, duck, lion), then wild, ocean, insects.
2. **Draft facts and get them checked.** 4 facts, each something a 2-5 year old can see or copy
   (size, body part, sound, food, movement, babies). Record every claim and a reputable source
   (National Geographic Kids, Britannica, a zoo or WWF page) in `facts_checked`. No fact without a source.
   Avoid scary content (hunting, death), and "fun facts" that are myths.
3. **Copy `episodes/elephant.json`** and keep the scene order:
   `intro → mystery (sound) → reveal → 4 fact scenes → legs (counting) → baby → song → recap → outro`.
4. **Write for toddlers:**
   - Short sentences, about 5-9 words. Simple words only.
   - Say the animal's name 5+ times. Say each fact twice.
   - Every fact scene asks the child to **say**, **copy** or **count** something, followed by a `pause` of 2.0-2.4 s.
   - Slow, warm voice: `rate` around `-12%`. No sarcasm, no fast jokes.
   - Target 330-420 spoken words, which renders at 3-4 minutes.
5. **Get the user's approval** of the script before rendering the full episode.
6. **Render**, check the stills, then the video (see below).
7. **Before publishing:** replace the placeholder animal call with a real recording that allows commercial use
   (save it in `assets/sounds/`, set `animal.soundFile`; it is trimmed and levelled automatically), mark the upload **Made for Kids**, and paste `out/<id>/description.txt` (it includes the music credits).
   The song scene gets its own tune from `songMusic` (the main music dips out while it plays).

## Art (storybook style)

Art is made by the user in an image app from `art/<animal>/PROMPTS.md`, using the approved
character sheets as references. Layout per animal:

- `art/<animal>/poses/*.png`: one character per image on white (owl-front/blink/talk/wave/listen, <animal>-stand/blink/... poses)
- `art/<animal>/backgrounds/bg-*.png`: wide 16:9 paintings, no characters
- optional `art/<animal>/props/prop-*.png`: props on white (car, food), cut out by prep-art.py

Run `python3 -I scripts/prep-art.py art/<animal>` to make clean cutouts in `art/<animal>/cut/` (props from `props/` go to `cut-props/`).
Then run `python3 -I scripts/rig-wings.py art/<animal>` (needs `pip install opencv-python-headless`) so Ollie can flap his
wings: it splits owl-front into body + two wings. He then sways them idly, gestures while he talks, flaps fast at the start
of excited lines ("...!") and dances to the beat in the song. He also makes gentle gestures set off by words
(wave on "hello/friends/bye", point at the animal on its name in the reveal, cheer on "yay/great", open wings on
"thank", shrug on "who"): edit `GESTURES` in `render-storybook.mjs` for a new animal or script. Without these files he is drawn as one still picture.
Run `python3 -I scripts/rig-ears.py art/<animal>` to split the ears off the `elephant-ears` pose so they flap
(gently all the time, big flaps after "flap"), and `python3 -I scripts/free-butterflies.py art/<animal>` to lift
painted butterflies out of a background (sky painted back in `backgrounds-hd/<bg>-clean.jpg`) so they flutter around.
Both scripts hold their outlines/positions at the top: adjust them when the art changes.
If backgrounds are smaller than 1920 px wide, run `models/chatterbox-venv/bin/python -I scripts/upscale-backgrounds.py art/<animal>`
(Real-ESRGAN, about 2 minutes per image; weights in `models/upscale/RealESRGAN_x4plus.pth` from the Real-ESRGAN GitHub releases).
It removes the white background and stray slivers, and lines up blink/talk images with their base pose
so only the eyes or beak change. Check that nothing touches the image edges before accepting a pose.

For a new animal (see the Lion episode as the example):
- Set `"shared_art": "art/elephant"` in the episode to reuse Ollie, the backgrounds and the butterflies,
  so only the new animal's pictures are needed.
- If its poses arrive as one combined picture, cut it into one file per pose in `art/<animal>/poses/`.
  If they are small (under ~700 px), run `models/chatterbox-venv/bin/python -I scripts/upscale-backgrounds.py art/<animal> --poses`
  (originals kept in `poses-original/`), then `prep-art.py`. Add its blink to `VARIANTS` in prep-art.py.
- Add the animal to `ANIMAL_POSES` in `render-storybook.mjs` (stand, blink, reveal pose, goodbye pose, 4 recap pictures)
  and write its fact scenes next to the lion ones. Shared helpers: `sinceWord(/word/)` (act on a spoken word),
  `countCam` + `countBubbles` (counting with the camera close in), `sleepyZ`, `tumble`.
- `animal.soundVolume` (e.g. 0.65) softens a sound that is too strong for toddlers.
- `"owl_side": "right"` puts Ollie on the right in the scenes he shares with the animal (mystery, reveal, outro), so the animal stands on the left facing him; change it now and then to break the routine.
- `ANIMAL_POSES.<kind>.heroH / outroH / silhouetteH` size a tall animal (giraffe) in those shared scenes.
Keep Ollie, captions, fonts and pacing unchanged.

## Voice

Ollie's narration uses **Chatterbox** (free, open source, MIT), copying the reference voice in
`assets/voices/ollie-reference.mp3` so every episode sounds like the same host. Each line's emotion
comes from its mood: set `"mood"` on a segment (`excited`, `happy`, `curious`, `whisper`, `calm`, `sing`,
`playful` = soft and smiley, used for "stomp... stomp" so it never sounds bossy),
or leave it out and it is picked automatically (`!` excited, `?` curious, facts calm, song lines sing).
Lines are cached in `out/<id>/tts/`; change a line's text or mood and only that line is remade.
If one take sounds odd, add `"mood"` or reword it slightly and re-render. Avoid one-word lines ("One."):
the voice mumbles them; say "One leg!" instead.
If a take sounds echoey or garbled, add `"seed": 1` (or 2, 3...) to that segment for a fresh take of the same line.

One-time install (about 2 GB, kept out of git under `models/`):

```
python3 -m venv models/chatterbox-venv
models/chatterbox-venv/bin/pip install --index-url https://download.pytorch.org/whl/cpu torch==2.6.0 torchaudio==2.6.0
models/chatterbox-venv/bin/pip install chatterbox-tts
```

On CPU it makes roughly 1 second of speech per 5 seconds (about 15 minutes per episode).
Remove the `"tts"` block from an episode to fall back to the faster Edge voice (`voice`, `rate`).

## Hindi

Copy the episode, translate `say` lines into simple spoken Hindi (Hindustani, not formal Sanskritised Hindi),
set `"language": "hi"`, `"voice": "hi-IN-SwaraNeural"` and translate the on-screen labels.
Add a Devanagari font (e.g. Noto Sans Devanagari, OFL) to `assets/fonts/`; the renderer loads any TTF there.
Publish Hindi on its own channel.

## Commands

Run from this folder, once: `npm install` and `pip install edge-tts numpy scipy pillow`.
(`scripts/render-episode.mjs` is the older code-drawn version, kept for reference.)

```
node scripts/render-storybook.mjs episodes/elephant.json --stills        # one PNG per scene (fast check)
node scripts/render-storybook.mjs episodes/elephant.json --at 61.5,120  # PNGs at exact times (out/<id>/stills-at/)
node scripts/render-storybook.mjs episodes/elephant.json --seconds 30    # first 30 s with voice
node scripts/render-storybook.mjs episodes/elephant.json                 # full 1080p episode
node scripts/render-storybook.mjs episodes/elephant.json --preview-silent # no voice (offline)
```

Output lands in `out/<id>/`: `<id>.mp4`, `<id>.vtt` (upload as captions), `description.txt`.

## Quality bar (keep it light)

- Look at the `--stills` sheet: nothing overlaps the caption, the animal reads clearly, labels are spelled right.
- Watch the full video once at 1x with sound: voice clear over music, pauses long enough to answer, no sudden loud sounds.
- Calm pacing: no flashing, no fast cuts, no shaking camera. One idea per scene.
