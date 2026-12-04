#!/usr/bin/env python3
"""OpenCV helper for the scale LCD reader (lcdreader.js / cvhelper.js) on the Linux edge.

Straightens the scale display before the 7-segment reader looks at it:
  1. JPEG decode (libjpeg-turbo, much faster than the JavaScript decoder);
  2. perspective warp of the 4 corners CS clicked in the console (camera beside / above the scale):
     the display becomes an upright rectangle, digits no longer slanted or tilted.
The 7-segment reading and all its safety checks stay in lcdreader.js (its local-mean threshold
already handles glare). Tested and left off by default: CLAHE and a 3x3 median blur — on 108 test
pictures both lost thin segments of small digits and caused misreads (21.880 → 1.880); the warp alone
read 92/108 with no misread, against 83/108 for the reader without OpenCV. LCD_CV_CLAHE=1 /
LCD_CV_MEDIAN=1 turn them on for experiments.

Protocol on stdin/stdout, binary frames: [u32 big-endian length][JSON] then [u32 length][bytes].
  request : {"quad": [[x,y] x4 as fractions, order: top-left, top-right, bottom-right, bottom-left
             of the digits]} + JPEG bytes
  response: {"w", "h", "roi": {x,y,w,h} the display inside the picture, "ms"} or {"error"} + gray bytes
The first response, before any request, is {"ready": true, "cv": version}.
Needs python3-opencv (Debian/Ubuntu: apt install python3-opencv).
"""
import json
import struct
import sys
import time

import os

import cv2
import numpy as np

MARGIN = float(os.environ.get('LCD_CV_MARGIN', '0.25'))  # border around the straightened display (the reader drops parts touching the edge)
MAX_SIDE = 1400  # cap on the warped picture's long side


def read_exact(n):
    buf = b''
    while len(buf) < n:
        chunk = sys.stdin.buffer.read(n - len(buf))
        if not chunk:
            raise EOFError
        buf += chunk
    return buf


def read_frame():
    (n,) = struct.unpack('>I', read_exact(4))
    head = json.loads(read_exact(n)) if n else {}
    (m,) = struct.unpack('>I', read_exact(4))
    return head, read_exact(m)


def write_frame(head, data=b''):
    h = json.dumps(head).encode()
    out = sys.stdout.buffer
    out.write(struct.pack('>I', len(h)) + h + struct.pack('>I', len(data)) + data)
    out.flush()


clahe = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(4, 8))


def straighten(head, jpeg):
    img = cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_GRAYSCALE)
    if img is None:
        return {'error': 'gambar tidak bisa dibuka'}, b''
    H, W = img.shape
    quad = np.array([[float(p[0]) * W, float(p[1]) * H] for p in head['quad']], dtype=np.float32)
    if quad.shape != (4, 2):
        return {'error': 'quad harus 4 titik'}, b''
    # size of the straightened display = its size in the camera (keeps the reader's pixel checks honest)
    top = np.linalg.norm(quad[1] - quad[0])
    bottom = np.linalg.norm(quad[2] - quad[3])
    left = np.linalg.norm(quad[3] - quad[0])
    right = np.linalg.norm(quad[2] - quad[1])
    w, h = float(max(top, bottom)), float(max(left, right))
    if w < 12 or h < 8:
        return {'error': 'area terlalu kecil'}, b''
    k = min(1.0, MAX_SIDE / max(w, h))
    w, h = w * k, h * k
    mx, my = w * MARGIN, h * MARGIN
    dst = np.array([[mx, my], [mx + w, my], [mx + w, my + h], [mx, my + h]], dtype=np.float32)
    M = cv2.getPerspectiveTransform(quad, dst)
    ow, oh = int(round(w + 2 * mx)), int(round(h + 2 * my))
    out = cv2.warpPerspective(img, M, (ow, oh), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    if os.environ.get('LCD_CV_PAINT') == '1':
      # Only the display inside the 4 corners: the bezel, buttons and shadow around it are painted over
      # with the display's own background, so a digit near the edge can never merge into the bezel.
      # (a little inside the corners: the display's dark rim left at the very edge reads as a "1")
      ix, iy = max(2, w * 0.03), max(2, h * 0.05)
      x0, y0, x1, y1 = int(round(mx + ix)), int(round(my + iy)), int(round(mx + w - ix)), int(round(my + h - iy))
      bw, bh = max(1, int(w * 0.04)), max(1, int(h * 0.06))
      band = np.concatenate([out[y0:y0 + bh, x0:x1].ravel(), out[y1 - bh:y1, x0:x1].ravel(),
                             out[y0:y1, x0:x0 + bw].ravel(), out[y0:y1, x1 - bw:x1].ravel()])
      bg = int(np.median(band)) if band.size else int(np.median(out))
      inside = out[y0:y1, x0:x1].copy()
      out[:] = bg
      out[y0:y1, x0:x1] = inside
    if os.environ.get('LCD_CV_CLAHE') == '1':
        out = clahe.apply(out)
    if os.environ.get('LCD_CV_MEDIAN') == '1':
        out = cv2.medianBlur(out, 3)
    roi = {'x': mx / ow, 'y': my / oh, 'w': w / ow, 'h': h / oh}
    # Focus: Laplacian variance of the display, relative to its contrast (a blurred display merges
    # segments: 8 and 9, 0 and 9 become indistinguishable). Measured on the straightened display only.
    disp = out[int(my):int(my + h), int(mx):int(mx + w)]
    if disp.size:
        lap = cv2.Laplacian(disp, cv2.CV_32F).var()
        p5, p95 = np.percentile(disp, (5, 95))
        sharp = float(lap / max(1.0, (p95 - p5)) ** 2 * 100)
    else:
        sharp = 0.0
    return {'w': ow, 'h': oh, 'roi': roi, 'scale': float(k), 'sharp': round(sharp, 2)}, np.ascontiguousarray(out).tobytes()


def main():
    write_frame({'ready': True, 'cv': cv2.__version__})
    while True:
        try:
            head, jpeg = read_frame()
        except EOFError:
            return
        t0 = time.perf_counter()
        try:
            res, data = straighten(head, jpeg)
        except Exception as e:  # one bad frame must not stop the helper
            res, data = {'error': str(e)[:200]}, b''
        res['ms'] = round((time.perf_counter() - t0) * 1000, 1)
        write_frame(res, data)


if __name__ == '__main__':
    main()
