"""Inventory an asset pack (a .zip or a folder).

Usage: python3 tools/inventory.py PACK [OUT_DIR]

Prints counts by file type, every image's size and, when the file name carries
a frame size such as "Car (16 x 16).png", how many frames the sheet holds.
If OUT_DIR is given, it also writes contact sheets of the images there.
"""
import sys, os, re, zipfile, tempfile, collections
from PIL import Image

FRAME = re.compile(r"\((\d+)\s*x\s*(\d+)\)")


def open_pack(path):
    if os.path.isdir(path):
        return path
    tmp = tempfile.mkdtemp(prefix="pack_")
    with zipfile.ZipFile(path) as z:
        for m in z.infolist():
            dest = os.path.realpath(os.path.join(tmp, m.filename))
            if not dest.startswith(os.path.realpath(tmp) + os.sep):
                continue  # skip entries that would escape the folder
            z.extract(m, tmp)
    return tmp


def main():
    root = open_pack(sys.argv[1])
    out = sys.argv[2] if len(sys.argv) > 2 else None
    by_ext = collections.Counter()
    images = []
    for d, _, files in os.walk(root):
        for f in sorted(files):
            p = os.path.join(d, f)
            ext = os.path.splitext(f)[1].lower() or "(none)"
            by_ext[ext] += 1
            if ext in (".png", ".gif", ".jpg", ".jpeg", ".webp"):
                images.append(p)

    print("Files by type:")
    for ext, n in by_ext.most_common():
        print(f"  {ext:8} {n}")

    print("\nImages:")
    for p in images:
        rel = os.path.relpath(p, root)
        try:
            w, h = Image.open(p).size
        except Exception as e:  # unreadable image
            print(f"  {rel}: unreadable ({e})")
            continue
        m = FRAME.search(os.path.basename(p))
        frames = ""
        if m:
            fw, fh = int(m.group(1)), int(m.group(2))
            if fw and fh and w % fw == 0 and h % fh == 0:
                frames = f"  {w // fw}x{h // fh} frames of {fw}x{fh}"
        print(f"  {rel}: {w}x{h}{frames}")

    if out:
        os.makedirs(out, exist_ok=True)
        make_contact_sheets(root, images, out)


def make_contact_sheets(root, images, out, cell=96, cols=8, per_sheet=64):
    for start in range(0, len(images), per_sheet):
        chunk = images[start:start + per_sheet]
        rows = (len(chunk) + cols - 1) // cols
        sheet = Image.new("RGBA", (cols * cell, rows * cell), (40, 42, 54, 255))
        for i, p in enumerate(chunk):
            try:
                im = Image.open(p).convert("RGBA")
            except Exception:
                continue
            im.thumbnail((cell - 8, cell - 8), Image.NEAREST)
            sheet.alpha_composite(im, ((i % cols) * cell + (cell - im.width) // 2,
                                       (i // cols) * cell + (cell - im.height) // 2))
        sheet.save(os.path.join(out, f"contact_{start // per_sheet + 1:02}.png"))


if __name__ == "__main__":
    main()
