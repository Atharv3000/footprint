"""Text reading for packaging, nutrition labels, receipts and recipe photos.

Uses RapidOCR (PP-OCR detection + recognition models run with ONNX Runtime; Apache-2.0).
The models ship inside the `rapidocr` wheel, so nothing is downloaded at run time.
"""
from __future__ import annotations

import os
import threading
from dataclasses import dataclass
from functools import lru_cache

import numpy as np
from PIL import Image, ImageOps

MAX_SIDE = 1600  # longer side in pixels; bigger photos are shrunk (text stays readable, OCR is ~3x faster)


@dataclass
class Line:
    text: str
    score: float
    x0: float
    y0: float
    x1: float
    y1: float
    slope: float | None = None  # dy/dx of this line's own baseline after deskewing; None when the box is too short to tell

    @property
    def h(self) -> float:
        return self.y1 - self.y0

    @property
    def cy(self) -> float:
        return (self.y0 + self.y1) / 2


class _Engine:
    def __init__(self):
        import logging
        from rapidocr import RapidOCR
        logging.getLogger('RapidOCR').setLevel(logging.ERROR)
        n = os.environ.get('FOOTPRINT_OCR_THREADS')  # e.g. "2" on a small machine; default: all cores
        self.ocr = RapidOCR(params={'EngineConfig.onnxruntime.intra_op_num_threads': int(n)}) if n else RapidOCR()
        self.lock = threading.Lock()

    def __call__(self, bgr: np.ndarray):
        with self.lock:
            return self.ocr(bgr)


@lru_cache(maxsize=1)
def engine() -> _Engine:
    return _Engine()


def available() -> bool:
    try:
        engine()
        return True
    except Exception:  # noqa: BLE001 - OCR is optional; callers fall back
        return False


def prepare(img: Image.Image) -> Image.Image:
    img = ImageOps.exif_transpose(img).convert('RGB')
    scale = MAX_SIDE / max(img.size)
    if scale < 1:
        img = img.resize((round(img.width * scale), round(img.height * scale)), Image.BILINEAR)
    return img


def _skew(boxes) -> float:
    """Median text angle (radians) of the wider boxes; photos of packs and receipts are often a few degrees off."""
    angles = []
    for b in boxes:
        (x0, y0), (x1, y1) = b[0], b[1]
        w = np.hypot(x1 - x0, y1 - y0)
        h = np.hypot(b[3][0] - x0, b[3][1] - y0)
        if w > 2 * h and w > 20:
            angles.append(np.arctan2(y1 - y0, x1 - x0))
    return float(np.median(angles)) if angles else 0.0


def detect(img: Image.Image) -> list[tuple[np.ndarray, str, float]]:
    """Raw OCR output: (4-corner box in pixels of the prepared image, text, score) for every text box found."""
    img = prepare(img)
    out = engine()(np.asarray(img)[:, :, ::-1].copy())
    if out is None or out.boxes is None:
        return []
    return [(np.asarray(b, dtype=float), str(t).strip(), float(sc)) for b, t, sc in zip(out.boxes, out.txts, out.scores)]


def layout(raw: list[tuple[np.ndarray, str, float]], min_score: float = .5) -> list[Line]:
    """Raw boxes -> text lines in reading order (top to bottom, then left to right), in deskewed coordinates."""
    keep = [(b, t, sc) for b, t, sc in raw if t and sc >= min_score]
    lines = []
    a = _skew([b for b, _, _ in keep])
    c, s_ = np.cos(-a), np.sin(-a)
    rot = np.array([[c, -s_], [s_, c]])
    for box, text, score in keep:
        pts = box @ rot.T  # rotate so text lines are horizontal
        w, h = np.hypot(*(pts[1] - pts[0])), np.hypot(*(pts[3] - pts[0]))
        dx = pts[1][0] - pts[0][0]
        slope = float((pts[1][1] - pts[0][1]) / dx) if w > 2.5 * h and w > 20 and dx > 0 else None
        lines.append(Line(text, score, float(pts[:, 0].min()), float(pts[:, 1].min()), float(pts[:, 0].max()), float(pts[:, 1].max()), slope))
    lines.sort(key=lambda l: (l.cy, l.x0))
    return lines


def read(img: Image.Image, min_score: float = .5) -> list[Line]:
    """All text lines in reading order (top to bottom, then left to right), in deskewed coordinates."""
    return layout(detect(img), min_score)


def rows(lines: list[Line], tol: float = .5, bend: bool = False) -> list[list[Line]]:
    """Group text boxes that sit on the same printed line, each row left to right.

    A box joins a row when its centre is within `tol` x the smaller text height of the row's median
    centre (comparing with the whole row's extent would chain neighbouring lines together).

    `bend=True` is for tables on photos taken at an angle or on curved packs, where printed rows are not
    parallel: rows are then followed from left to right along each box's own slope (see `_rows_bent`).
    """
    if bend:
        return _rows_bent(lines, tol)
    out: list[list[Line]] = []
    for ln in sorted(lines, key=lambda l: l.cy):
        best, best_d = None, None
        for row in out[-4:]:
            cy = float(np.median([l.cy for l in row]))
            h = float(np.median([l.h for l in row]))
            d = abs(ln.cy - cy) / max(1e-6, min(h, ln.h))
            if d <= tol and (best_d is None or d < best_d):
                best, best_d = row, d
        if best is not None:
            best.append(ln)
        else:
            out.append([ln])
    for row in out:
        row.sort(key=lambda l: l.x0)
    out.sort(key=lambda r: float(np.median([l.cy for l in r])))
    return out


def _rows_bent(lines: list[Line], tol: float) -> list[list[Line]]:
    """Rows for perspective and curved photos: a box joins the row whose right-most box points at it.

    Wide boxes know their own slope; every box uses the median slope of the three nearest wide boxes.
    Going left to right, the row's last box is extended along the mean of the two slopes to the new
    box's position, and the new box joins when it lies within `tol` x the smaller text height of that line.
    """
    known = [l for l in lines if l.slope is not None and (l.x1 - l.x0) > 4 * l.h] or [l for l in lines if l.slope is not None]

    def slope(l: Line) -> float:
        if not known:
            return 0.0
        cx = (l.x0 + l.x1) / 2
        near = sorted(known, key=lambda k: (k.cy - l.cy) ** 2 + ((k.x0 + k.x1) / 2 - cx) ** 2)[:3]
        return float(np.median([k.slope for k in near]))  # one box's corners are noisy; three neighbours agree

    sl = {id(l): slope(l) for l in lines}
    out: list[list[Line]] = []
    for ln in sorted(lines, key=lambda l: l.x0):
        cx = (ln.x0 + ln.x1) / 2
        best, best_d = None, None
        for row in out:
            last = row[-1]
            lx = (last.x0 + last.x1) / 2
            y = last.cy + (sl[id(last)] + sl[id(ln)]) / 2 * (cx - lx)
            d = abs(ln.cy - y) / max(1e-6, min(last.h, ln.h))
            if d <= tol and (best_d is None or d < best_d):
                best, best_d = row, d
        if best is not None:
            best.append(ln)
        else:
            out.append([ln])
    out.sort(key=lambda r: r[0].cy - sl[id(r[0])] * r[0].x0)  # where the row would meet the left edge
    return out


def row_text(row: list[Line]) -> str:
    return ' '.join(l.text for l in row)


def text_of(img: Image.Image) -> str:
    """Plain text, one printed line per line."""
    return '\n'.join(row_text(r) for r in rows(read(img)))
