"""Cut the 3D illustrations out of the CloudJudge reference mock-ups (artifacts/ui-review/3d-reference).

Only the illustration is kept: each box is chosen to exclude rendered text, forms and tables. The sky behind it is
removed with OpenCV GrabCut (seeded with the sky colour from the crop border) and the edge is feathered so the cut-out
sits on any sky background. Output: frontend/src/assets/3d/<name>.webp (RGBA).

Usage: python -I frontend/scripts/extract_3d_assets.py <reference-dir> <output-dir> [name ...]
"""

import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

# name: (reference number, (x0, y0, x1, y1) in the 1487x1058 mock-up, output width in px, mode)
# mode "object": saturated subjects (cubes, bolts, islands); every colour seen on the crop border counts as sky.
# mode "cloud": subjects made of white clouds; only the blue sky on the border counts as background and the crop
# box itself seeds GrabCut, so the white cloud body is kept.
# mode "hull": like "object", then the convex hull of each large part is made opaque, for objects with white faces
# (clock dial, folder sheets, magnifier glass) that would otherwise be cut away with the sky.
ASSETS: dict[str, tuple[int, tuple[int, int, int, int], int, str]] = {
    "island-cube": (1, (10, 365, 775, 1010), 640, "object"),
    "cloud-bolt": (2, (280, 455, 625, 760), 300, "object"),
    "laptop-island": (3, (0, 425, 770, 1050), 640, "object"),
    "magnifier": (5, (700, 540, 830, 720), 130, "object"),
    "cube": (2, (100, 368, 262, 532), 160, "object"),
    "bolt": (2, (660, 335, 795, 525), 130, "object"),
    "medal": (7, (565, 485, 750, 680), 180, "object"),
    "error-x": (8, (1290, 512, 1385, 610), 96, "object"),
    "warning": (9, (1275, 440, 1410, 580), 130, "object"),
    "clock": (10, (1005, 100, 1215, 330), 210, "hull"),
    "document": (11, (1110, 105, 1420, 375), 300, "object"),
    "books-cube": (13, (845, 165, 1290, 355), 420, "object"),
    "grad-cap": (14, (105, 160, 370, 300), 240, "object"),
    "classroom": (15, (110, 135, 280, 275), 170, "object"),
    "shield-island": (16, (395, 140, 1090, 670), 560, "object"),
    "teach-scene": (18, (835, 105, 1275, 330), 420, "object"),
    "folder-code": (20, (825, 115, 1080, 300), 260, "hull"),
}


def sky_mask(rgb: np.ndarray, border: int = 8, blue_only: bool = False) -> np.ndarray:
    """Distance (CIELAB) of every pixel to the sky colours sampled on the crop border."""
    h, w, _ = rgb.shape
    edge = np.concatenate([rgb[:border].reshape(-1, 3), rgb[-border:].reshape(-1, 3), rgb[:, :border].reshape(-1, 3), rgb[:, -border:].reshape(-1, 3)])
    if blue_only:
        # Keep only clearly blue sky samples (blue well above red): white and pale cloud pixels are not background.
        e = edge.astype(int)
        blue = edge[(e[:, 2] - e[:, 0] > 38)]
        edge = blue if len(blue) > 50 else edge
    lab = cv2.cvtColor(rgb, cv2.COLOR_RGB2LAB).astype(np.float32)
    edge_lab = cv2.cvtColor(edge.reshape(-1, 1, 3), cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(np.float32)
    # Distance to the nearest of a few border colour clusters (sky is a gradient, not one colour).
    k = 6
    _, _, centers = cv2.kmeans(edge_lab, k, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 20, 0.5), 3, cv2.KMEANS_PP_CENTERS)
    d = np.min(np.linalg.norm(lab[:, :, None, :] - centers[None, None, :, :], axis=3), axis=2)
    return d


def cut(rgb: np.ndarray, mode: str) -> np.ndarray:
    h, w, _ = rgb.shape
    dist = sky_mask(rgb, blue_only=mode == "cloud")
    mode_base = "object" if mode == "hull" else mode
    mask = np.full((h, w), cv2.GC_PR_BGD, np.uint8)
    if mode_base == "cloud":
        mask[dist > 10] = cv2.GC_PR_FGD
        mask[dist < 4] = cv2.GC_BGD
    else:
        mask[dist > 14] = cv2.GC_PR_FGD
        mask[dist > 40] = cv2.GC_FGD
        mask[dist < 5] = cv2.GC_BGD
    b = 3
    mask[:b, :] = mask[-b:, :] = cv2.GC_BGD
    mask[:, :b] = mask[:, -b:] = cv2.GC_BGD
    bgd = np.zeros((1, 65), np.float64)
    fgd = np.zeros((1, 65), np.float64)
    cv2.grabCut(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), mask, None, bgd, fgd, 6, cv2.GC_INIT_WITH_MASK)
    fg = np.where((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
    fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    # Drop specks: keep components larger than 0.4% of the crop.
    n, labels, stats, _ = cv2.connectedComponentsWithStats(fg)
    keep = np.zeros_like(fg)
    for i in range(1, n):
        if stats[i, cv2.CC_STAT_AREA] > 0.004 * h * w:
            keep[labels == i] = 255
    # Fill holes so shaded cloud areas inside the object stay opaque.
    inv = cv2.bitwise_not(keep)
    n2, lab2, st2, _ = cv2.connectedComponentsWithStats(inv)
    for i in range(1, n2):
        x, y, ww, hh, area = st2[i]
        if x > 0 and y > 0 and x + ww < w and y + hh < h:
            keep[lab2 == i] = 255
    if mode == "hull":
        n3, lab3, st3, _ = cv2.connectedComponentsWithStats(keep)
        for i in range(1, n3):
            if st3[i, cv2.CC_STAT_AREA] > 0.03 * h * w:
                pts = cv2.findNonZero((lab3 == i).astype(np.uint8))
                cv2.fillConvexPoly(keep, cv2.convexHull(pts), 255)
    # Feather: a soft 2-3 px edge plus a gentle fade where the cut meets the sky.
    alpha = cv2.GaussianBlur(keep.astype(np.float32), (0, 0), 1.6)
    return np.clip(alpha, 0, 255).astype(np.uint8)


def main() -> None:
    ref_dir, out_dir = Path(sys.argv[1]), Path(sys.argv[2])
    names = sys.argv[3:] or list(ASSETS)
    out_dir.mkdir(parents=True, exist_ok=True)
    for name in names:
        ref, (x0, y0, x1, y1), width, mode = ASSETS[name]
        src = next(ref_dir.glob(f"ref-{ref:02d}.*"))
        rgb = np.array(Image.open(src).convert("RGB"))[y0:y1, x0:x1]
        alpha = cut(rgb, mode)
        ys, xs = np.nonzero(alpha > 8)
        if len(ys) == 0:
            print(f"{name}: nothing left after removing the sky, skipped")
            continue
        rgba = np.dstack([rgb, alpha])[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
        img = Image.fromarray(rgba, "RGBA")
        if img.width > width:
            img = img.resize((width, round(img.height * width / img.width)), Image.LANCZOS)
        out = out_dir / f"{name}.webp"
        img.save(out, "WEBP", quality=86, method=6)
        print(f"{name}: {img.width}x{img.height} {out.stat().st_size // 1024} KiB")


if __name__ == "__main__":
    main()
