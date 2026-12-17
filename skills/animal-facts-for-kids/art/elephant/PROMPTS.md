# Image prompts: Elephant episode (storybook style)

Make all images in **one tool** (Gemini app or ChatGPT) and **one chat**, so the style stays the same.
Save each image with the file name shown (e.g. `owl-sheet.png`) and upload them back.

## Rules for every image
- No text, letters or numbers in the picture.
- Characters: **one character per image, full body, on a plain pure white background**, no shadow on the ground, nothing cut off at the edges.
- Backgrounds: **wide 16:9, no animals or people**, keep the lower middle fairly open (characters go there).
- If a character comes out looking different from the approved sheet, regenerate it. Consistency matters more than any one picture.

## Style block (pasted into every prompt below)
> Style: soft children's picture-book illustration for toddlers, gentle watercolor and colored-pencil texture, rounded chubby shapes, big shiny friendly eyes, rosy cheeks, thin warm-brown outlines, warm pastel colors, soft daylight, cozy and calm, high detail, clean edges.

---

## Step 1: character sheets (make these first, send them to Claude for approval)

### `owl-sheet.png`
```
Create a character sheet for "Ollie", a cute baby owl who hosts a TV show for toddlers. Ollie is small and round with fluffy caramel-brown feathers, a cream belly with tiny heart-shaped feather patterns, two little ear tufts, huge round amber eyes, a tiny orange beak, short orange feet, and a small teal scarf. Show Ollie 3 times side by side on a plain pure white background: front view smiling, three-quarter view, and waving one wing. Same character in all three. No text.
Style: soft children's picture-book illustration for toddlers, gentle watercolor and colored-pencil texture, rounded chubby shapes, big shiny friendly eyes, rosy cheeks, thin warm-brown outlines, warm pastel colors, soft daylight, cozy and calm, high detail, clean edges.
```

### `elephant-sheet.png`
```
Create a character sheet for "Ellie", a cute young elephant for a toddler show. Ellie is soft blue-grey with a chubby round body, big floppy ears with pink insides, a long curvy trunk, big shiny friendly eyes with long lashes, rosy cheeks, small rounded toes, a tiny tail, and no tusks. Show Ellie 3 times side by side on a plain pure white background: side view facing right, three-quarter view facing right, and front view. Same character in all three. No text.
Style: soft children's picture-book illustration for toddlers, gentle watercolor and colored-pencil texture, rounded chubby shapes, big shiny friendly eyes, rosy cheeks, thin warm-brown outlines, warm pastel colors, soft daylight, cozy and calm, high detail, clean edges.
```

---

## Step 2: poses (upload the approved sheet with each prompt)

Start each prompt with: **"Using the attached character sheet, draw exactly the same character. "**

### Ollie (5 images)
| File | Prompt (after the line above + style block) |
|---|---|
| `owl-front.png` | Ollie standing, facing the viewer, happy closed-mouth smile, eyes open, wings down. Full body, plain pure white background. |
| `owl-blink.png` | Exactly the same pose as owl-front, but both eyes gently closed (happy blink). Full body, plain pure white background. |
| `owl-talk.png` | Exactly the same pose as owl-front, but beak open as if cheerfully talking. Full body, plain pure white background. |
| `owl-wave.png` | Ollie facing the viewer, waving one wing high, big happy open-beak smile. Full body, plain pure white background. |
| `owl-listen.png` | Ollie facing slightly right, holding one wing behind an ear tuft as if listening to a sound, curious face. Full body, plain pure white background. |

### Ellie the elephant (8 images): side view facing right unless noted
| File | Prompt (after the line above + style block) |
|---|---|
| `elephant-stand.png` | Ellie standing calmly, side view facing right, trunk hanging down relaxed, gentle smile. Full body, plain pure white background. |
| `elephant-blink.png` | Exactly the same pose as elephant-stand, but eyes gently closed. Full body, plain pure white background. |
| `elephant-trunk-up.png` | Ellie side view facing right, trunk raised high and curled up, joyful open-mouth smile, as if trumpeting. Full body, plain pure white background. |
| `elephant-spray.png` | Ellie side view facing right, trunk raised, spraying a playful fountain of sparkly water drops from the trunk tip. Full body, plain pure white background. |
| `elephant-ears.png` | Ellie three-quarter view facing right, both big floppy ears spread wide open, happy face. Full body, plain pure white background. |
| `elephant-eat.png` | Ellie side view facing right, holding a bunch of green leaves in her curled trunk near her mouth, munching happily. Full body, plain pure white background. |
| `elephant-stomp.png` | Ellie side view facing right, one front foot lifted as if stomping or dancing, big happy smile. Full body, plain pure white background. |
| `elephant-calf.png` | A tiny baby elephant calf version of Ellie: smaller, rounder, bigger head, extra-big eyes, side view facing left, cheerful. Full body, plain pure white background. |

---

## Step 3: backgrounds (6 images, wide 16:9, no animals)

Start each with: **"Wide 16:9 background scene for a toddler show, no animals, no people, no text, matching the style of the attached character sheet. "**, then the style block.

| File | Used for | Prompt |
|---|---|---|
| `bg-savanna.png` | intro, reveal, legs | A sunny African savanna in the morning: soft rolling golden-green grass, a few rounded acacia trees, fluffy clouds, blue sky, gentle hills far away. Open grassy space in the lower middle. |
| `bg-mystery.png` | mystery sound | The same savanna but with tall grass and leafy bushes in the foreground, slightly shady, a curious mysterious mood but still friendly and bright. Open space in the middle. |
| `bg-waterhole.png` | trunk | A calm sparkling waterhole on the savanna with smooth rocks, reeds and little flowers, blue sky. Open sandy bank in the lower middle. |
| `bg-tree.png` | eating | A big leafy shady tree on the right side with low branches full of green leaves and a few fruits, soft dappled light, grass below. Open space on the left and middle. |
| `bg-meadow.png` | ears, song, baby | A flowery meadow with colorful wildflowers, butterflies far away, soft breeze, bright sunny sky. Open grassy space in the lower middle. |
| `bg-sunset.png` | recap, goodbye | The savanna at a warm golden sunset, pink and orange sky, gentle silhouettes of acacia trees, cozy calm mood. Open space in the lower middle. |

---

## Step 4: props (2 images): save into `art/elephant/props/`

Attach `elephant-sheet.png` so the style matches. Make each prop **on its own** and use the image's Download button.

### `prop-car.png`
```
Using the attached character sheet only as a style reference, draw a single small cute toy-like car for a toddler picture book: chubby rounded shape, cherry-red body, two round black wheels with grey hubs, light-blue windows, no driver, no people, no text or numbers. Side view, the car faces LEFT. Full object visible with plenty of empty space around it; nothing touches the edges. Plain pure white background, no ground shadow.
Style: soft children's picture-book illustration for toddlers, gentle watercolor and colored-pencil texture, rounded chubby shapes, thin warm-brown outlines, warm pastel colors, soft daylight, cozy and calm, high detail, clean edges.
```

### `prop-food.png`
```
Using the attached character sheet only as a style reference, draw a small friendly pile of elephant food for a toddler picture book: a few leafy green branches, a tuft of grass, two red apples and a small bunch of yellow bananas, all touching in one neat pile. No animals, no text. Full pile visible with plenty of empty space around it; nothing touches the edges. Plain pure white background, no ground shadow.
Style: soft children's picture-book illustration for toddlers, gentle watercolor and colored-pencil texture, rounded chubby shapes, thin warm-brown outlines, warm pastel colors, soft daylight, cozy and calm, high detail, clean edges.
```

**Total: 2 sheets + 13 poses + 6 backgrounds + 2 props = 23 images.**
