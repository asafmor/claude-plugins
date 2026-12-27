# visuals

Visual asset generation for coding agents.

- **`/codex-image-gen`** — generates images headlessly with the [Codex CLI](https://developers.openai.com/codex/cli)'s built-in image tool. It handles finished pieces with typography baked in (posters, Instagram posts and stories, ads, thumbnails, covers) and components that sit in a layout (website heroes, slide backgrounds, icons, sprites, textures). It covers platform sizes and safe zones, exact-copy prompts, editing one line of copy with `-i`, and letter-by-letter proofing. The bundled `scripts/process.py` resizes, composites your real logo, keys out backgrounds, trims, makes textures tile and exports.
- **`/remotion-videos`** — builds videos (trailers, promos, explainers, social clips) in React with [Remotion](https://www.remotion.dev/docs). It plans a beat sheet first, then scaffolds from a tested data-driven template (`assets/Trailer.tsx`), follows the frame-driven rules that prevent flicker, checks stills at transition and end frames, renders, and exports a web MP4, GIF preview and poster with ffmpeg.

- **`/photo-cutouts`** — turns photos into transparent PNG cutouts on your own computer: people, groups, heads, animals, products and held objects, with hair-level edges. It sorts and de-duplicates a pile of photos, asks you who is who and what to keep on a local page, brings back lost hands and hats, lightens, darkens and sharpens, adds paper borders and shadows, and hands over a searchable catalogue. Nothing is uploaded, and nothing is invented: every visible pixel comes from the photo.

  ![A photo of a couple, the cutout, and the cutout with the rest of the bouquet added](./skills/photo-cutouts/assets/examples/repair.webp)
  ![A photo of a man, then the cutout, his head, his headphones, and a version with a paper border](./skills/photo-cutouts/assets/examples/person.webp)

- **`/property-walkthrough`** — guides an agent from a floor plan or brochure to a 3D walkthrough in the browser that looks like a professional render: walk inside, look from above with cut-away walls, try furniture designs, change the time of day, film a demo. It is experience rather than a framework: an order of work, references for each subject (reading plans, layout, light, performance in Chrome on Windows, testing, film), small tested scripts, and a miniature app with traced light to learn from.

  ![The example flat: its plan in magenta over the model, a view inside, and the view from above](./skills/property-walkthrough/assets/example.webp)

## Prerequisites

- `codex` CLI, logged in (`codex login status`)
- `uv` (the script declares its own Pillow/numpy dependencies)
- For `/photo-cutouts`: about 10 GB of disk for models and packages on the first run. An NVIDIA card with more than 11 GB is best; it also runs on smaller cards and, more slowly, without one
- Node 18+ and `ffmpeg` for `/remotion-videos` (Remotion is free for teams of up to 3; larger companies need a licence)
- For `/property-walkthrough`: Node 22+, `uv`, and a real graphics card. Blender comes as a Python package (about 400 MB) when furniture is modelled; `ffmpeg` only for films

## Usage

```
/remotion-videos a 45s trailer for the game in this repo using gameplay captures
/codex-image-gen an Instagram post + story for our autumn sale, 20% off, ends Oct 31
/codex-image-gen a hero image and 6 feature icons for the landing page in site/
/photo-cutouts cut everyone out of the photos in ~/party, I need them for a collage
/photo-cutouts just the red mug from desk.jpg, on white, square, for our shop
/property-walkthrough here is the brochure of the flat I bought, show it to me in 3D with the furniture from the contract
/codex-image-gen slide backgrounds for a 10-slide deck about rail history, vintage poster style
```
