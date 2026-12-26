# Setup, speed and licences

## Needs

- `uv` (`uv --version`). Every script declares its own packages, and `uv` fetches Python 3.12 for the cutting scripts.
- About 3 GB for models and 6 GB for packages, downloaded once. After that it works offline.
- Linux, WSL and macOS on Apple silicon have been considered. **Tested:** WSL with an NVIDIA card, and the same machine with the card switched off (`--device cpu`). Apple graphics (`mps`) and plain Windows are supported by the code but have not been tested. If `mps` misbehaves, use `--device cpu`. `selftest.py` checks the parts that need no models in a few seconds.

## Which models run

| | Full | Lite |
| --- | --- | --- |
| Chosen when | NVIDIA card with more than 11 GB | Smaller card, Apple graphics, or none |
| Graphics memory measured | about 9.5 GB | about 3 GB |
| Time per 2 megapixel photo | 1 to 10 s, a big close-up of two people 15 to 30 s | about the same on a card; 20 to 90 s without one |
| Quality | Best on fine hair and cluttered scenes | Close to it on clear photos. More often takes in a neighbouring thing, or misses a held one |

Force a set with `--models full` or `--models lite`.

- **"Not enough graphics memory":** another program holds the card (`nvidia-smi` shows which). Close it, or add `--models lite`.
- **Very slow with a card:** another cutting job is running, or memory is full and spilling over. Run one at a time.
- **Many photos without a card:** let it run in the background. Finished photos are skipped, so a stopped run continues where it was.

## Licences

These are the licences the models state. Check them again before a commercial release.

| Model | Job | Licence |
| --- | --- | --- |
| RT-DETRv2 r101 | Finds people, animals and things | Apache 2.0 |
| SAM 2.1 (large, small) | Outlines each one | Apache 2.0 |
| BiRefNet (HR-matting, lite-2K) | Rough matte of what stands out | MIT |
| ViTMatte (base, small) | Hair-level edges | Apache 2.0 |
| ViTPose base | Body joints | Apache 2.0 |
| MediaPipe selfie multiclass | Hair, face, skin and clothes, for heads | Apache 2.0 |
| pymatting | Takes the old background's colour out of edges | MIT |

A licence on a model says nothing about the data it was trained on, and nothing about the **photo**: the user needs the right to use the picture, and people shown in advertising normally have to agree.

Tempting swaps to avoid in commercial work: `jonathandinu/face-parsing` and `briaai/RMBG-2.0` cut well, but are limited to non-commercial use.

BiRefNet ships its own code with the weights. `cutlib.py` pins the exact revision, so an update there can't change what runs here. Keep the pin if you change the model.
