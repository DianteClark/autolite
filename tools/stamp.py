"""Stamp a build version onto every local script URL so phones load fresh code after a push.

Usage: python3 tools/stamp.py            (run from the repo root before committing)

GitHub Pages lets browsers reuse files for up to 10 minutes, and browsers can keep JS modules
longer. Giving each release's script URLs a new ?v= makes the browser fetch them again as soon
as it has the new HTML. Every file gets the same stamp, so a shared module is only loaded once.
The pages read the stamp from their own script URL and show it, so you can tell which build is running.
"""
import pathlib, re, time

root = pathlib.Path(__file__).resolve().parent.parent
stamp = time.strftime('%Y%m%d-%H%M%S', time.gmtime())

# local ES module imports: from './x.js' or from './lib/x.js', with or without an old ?v=
imp = re.compile(r"""(from\s+['"])(\.{1,2}/[^'"?]+\.js)(\?v=[^'"]*)?(['"])""")
# module script tags in HTML: src="src/x.js"
tag = re.compile(r"""(<script type="module" src=")(src/[^"?]+\.js)(\?v=[^"]*)?(")""")

changed = []
for p in list(root.glob('src/**/*.js')) + list(root.glob('*.html')):
    text = p.read_text()
    new = imp.sub(lambda m: f'{m[1]}{m[2]}?v={stamp}{m[4]}', text)
    new = tag.sub(lambda m: f'{m[1]}{m[2]}?v={stamp}{m[4]}', new)
    if new != text:
        p.write_text(new)
        changed.append(str(p.relative_to(root)))
print(f'stamp {stamp}: {len(changed)} files')
