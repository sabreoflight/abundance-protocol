"""Upload the meditation media to R2 through the ma-media Worker's multipart door (Wrangler stops at 300 MiB).
  python upload_r2.py [file ...]      default: every .mp4/.m4a in ../content/meditations
Reads UPLOAD_KEY from .media-secrets (git-ignored). 50 MiB parts, each retried up to 5 times. Name files on the
command line to upload only those (e.g. to redo one after a stopped run); re-uploading a file replaces it.
"""
import json, sys, time, urllib.request, urllib.error
from pathlib import Path

HERE = Path(__file__).resolve().parent
SECRETS = dict(l.split("=", 1) for l in (HERE / ".media-secrets").read_text().split() if "=" in l)
BASE = "https://media.missionabundance.ca"
PART = 50 * 1024 * 1024
files = [Path(f) for f in sys.argv[1:]] or sorted(p for p in (HERE.parent / "content" / "meditations").iterdir() if p.suffix in (".mp4", ".m4a"))


def call(method, path, body=None, ctype=None, tries=5):
    for i in range(tries):
        req = urllib.request.Request(BASE + path, data=body, method=method, headers={"X-Upload-Key": SECRETS["UPLOAD_KEY"], "User-Agent": "ma-media-uploader/1.0", **({"Content-Type": ctype} if ctype else {})})
        try:
            with urllib.request.urlopen(req, timeout=600) as r:
                return json.loads(r.read() or b"{}")
        except (urllib.error.URLError, TimeoutError) as e:
            if i == tries - 1: raise
            print(f"    retry {i + 1} after {e}", flush=True); time.sleep(5 * (i + 1))


for f in files:
    key, size = f.name, f.stat().st_size
    t0 = time.time()
    up = call("POST", f"/_up/create?key={key}")["uploadId"]
    parts, n = [], 0
    with f.open("rb") as fh:
        while chunk := fh.read(PART):
            n += 1
            parts.append(call("PUT", f"/_up/part?key={key}&uploadId={urllib.parse.quote(up)}&n={n}", chunk, "application/octet-stream"))
            done = min(n * PART, size)
            print(f"  {key}: {done / 1e6:6.0f}/{size / 1e6:.0f} MB  ({done / 1e6 / (time.time() - t0):.2f} MB/s)", flush=True)
    r = call("POST", f"/_up/complete?key={key}&uploadId={urllib.parse.quote(up)}", json.dumps(parts).encode(), "application/json")
    ok = r.get("size") == size
    print(f"{key}: {'OK' if ok else 'SIZE MISMATCH'} {r.get('size')} bytes in {(time.time() - t0) / 60:.1f} min", flush=True)
