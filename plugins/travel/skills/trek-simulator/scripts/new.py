"""Set up a project folder for one trek: python3 new.py <folder> [--update]

Copies the app and the build tools and leaves a trek.yaml to fill in. Never touches trek.yaml, downloads or built data.
--update replaces src/ and tools/ with the versions of this skill; without it existing files are left alone.
"""
import shutil, sys
from pathlib import Path

SKILL = Path(__file__).resolve().parent.parent


def main(args):
    update = '--update' in args
    args = [a for a in args if a != '--update']
    if len(args) != 1:
        raise SystemExit(__doc__)
    out, new, kept = Path(args[0]).resolve(), 0, 0
    if SKILL in [out, *out.parents]:
        raise SystemExit('Pick a folder outside the skill')
    app, tools = SKILL / 'assets/app', SKILL / 'scripts'
    jobs = [(f, out / f.relative_to(app)) for f in sorted(app.rglob('*')) if f.is_file()]
    jobs += [(f, out / 'tools' / f.name) for f in sorted(tools.iterdir()) if f.suffix in ('.py', '.mjs', '.cjs') and f.name != 'new.py']
    jobs += [(SKILL / 'assets/trek.example.yaml', out / 'trek.yaml')]
    for src, dst in jobs:
        if dst.exists() and (not update or dst.name == 'trek.yaml'):
            kept += 1
            continue
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dst)
        new += 1
    ignore = out / '.gitignore'
    if not ignore.exists():
        ignore.write_text('node_modules/\ndist/\ndata-raw/\npublic/data/*\n!public/data/flora.webp\nshots/\n__pycache__/\n*.mp4\n')
    print(f'{out}: {new} files written, {kept} kept')
    print('Next: fill in trek.yaml, then in that folder:\n  npm install\n  npm run data      (uv run tools/build.py)\n  npm run check\n  npm start')


if __name__ == '__main__':
    main(sys.argv[1:])
