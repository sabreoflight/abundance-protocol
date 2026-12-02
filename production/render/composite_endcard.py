"""Builds the v3 teaser: original video untouched up to the end scene; in the end scene, each original
frame gets only the strip holding the changed lines swapped in from the new render (feathered edges).
The original audio is copied as is.
python -P -E composite.py <orig.mp4> <taildir> <y0> <y1> <out.mp4>
"""
import json, os, subprocess, sys
from PIL import Image

orig, tail, y0, y1, out = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
r = json.load(open(os.path.join(tail, 'range.json')))
start = int(round(r['last'] * 24))             # first frame of the end scene
end = int(round(r['dur'] * 24))
work = os.path.join(tail, 'orig')
os.makedirs(work, exist_ok=True)
# original frames of the end scene
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{start/24:.6f}', '-i', orig, '-frames:v', str(end - start),
                '-q:v', '1', '-start_number', str(start), os.path.join(work, 'f%06d.jpg')], check=True)
comp = os.path.join(tail, 'comp')
os.makedirs(comp, exist_ok=True)
F = 14  # feather height in px at each edge of the strip
mask = Image.new('L', (1080, y1 - y0), 255)
for i in range(F):
    v = int(255 * (i + 1) / (F + 1))
    for y in (i, y1 - y0 - 1 - i):
        mask.paste(v, (0, y, 1080, y + 1))
n = 0
for f in range(start, end):
    o = Image.open(os.path.join(work, f'f{f:06d}.jpg')).convert('RGB')
    t = Image.open(os.path.join(tail, f'f{f:06d}.jpg')).convert('RGB')
    o.paste(t.crop((0, y0, 1080, y1)), (0, y0), mask)
    o.save(os.path.join(comp, f'f{f:06d}.png'))
    n += 1
print('composited', n, 'frames', start, '..', end - 1)
# original video up to the end scene + composited end scene, original audio copied
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', orig, '-framerate', '24', '-start_number', str(start), '-i', os.path.join(comp, 'f%06d.png'),
                '-filter_complex', f'[0:v]trim=end_frame={start},setpts=PTS-STARTPTS[a];[1:v]setpts=PTS-STARTPTS,format=yuv420p[b];[a][b]concat=n=2:v=1:a=0[v]',
                '-map', '[v]', '-map', '0:a', '-c:v', 'libx264', '-crf', '18', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-r', '24',
                '-c:a', 'copy', '-movflags', '+faststart', out], check=True)
print('wrote', out)
