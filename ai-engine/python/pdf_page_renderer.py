#!/usr/bin/env python3
"""
BIS Education — Hybrid HD PDF Page Renderer & Text Extractor
Supports MRC / JBIG2 scanned textbooks (e.g., Round-Up) with zero black-text erosion.

Engine priority:
  1. pypdfium2 (Chrome / Edge PDFium engine — highest fidelity for MRC/JBIG2/JPX)
  2. PyMuPDF (fitz — MuPDF engine with high-accuracy rasterizer & text extraction)
  3. Ghostscript (gs CLI fallback when Python PDF wheels are not installed)

Optional scan enhancement (`--enhance 1`):
  Uses OpenCV (cv2) / Pillow (PIL) to deskew crooked scans, clean gray paper background,
  and gently sharpen dark text while preserving color illustrations.
  When `--enhance 0` (default), returns the pure unaltered PDFium/MuPDF render.

CLI usage:
  python3 pdf_page_renderer.py render --input book.pdf --output page.webp --page 6 --dpi 200 --enhance 0 --format webp
  python3 pdf_page_renderer.py meta --input book.pdf
  python3 pdf_page_renderer.py extract-text --input book.pdf --page-start 6 --page-end 8
"""

from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
from typing import Any, Dict, List, Optional, Tuple


def _has_module(name: str) -> bool:
    try:
        __import__(name)
        return True
    except Exception:
        return False


def _detect_engines() -> Dict[str, Any]:
    return {
        "pypdfium2": _has_module("pypdfium2"),
        "pymupdf": _has_module("fitz"),
        "pillow": _has_module("PIL"),
        "opencv": _has_module("cv2"),
        "numpy": _has_module("numpy"),
        "ghostscript": bool(shutil.which("gs")),
    }


def _apply_scan_enhancement_pil(pil_img: Any) -> Any:
    """
    Deskew crooked scans, clean dull gray paper background, and boost text clarity
    without destroying color illustrations.
    """
    try:
        import numpy as np  # type: ignore
    except Exception:
        # Lightweight Pillow-only fallback enhancement
        try:
            from PIL import ImageEnhance, ImageOps  # type: ignore

            img = pil_img.convert("RGB")
            img = ImageOps.autocontrast(img, cutoff=1)
            img = ImageEnhance.Contrast(img).enhance(1.18)
            img = ImageEnhance.Sharpness(img).enhance(1.35)
            return img
        except Exception:
            return pil_img

    img_rgb = pil_img.convert("RGB")
    arr = np.array(img_rgb)

    # 1) Optional deskew using OpenCV when available (clamped to +-6 deg so layouts never flip)
    try:
        import cv2  # type: ignore

        gray = cv2.cvtColor(arr, cv2.COLOR_RGB2GRAY)
        inv = cv2.bitwise_not(gray)
        _, thresh = cv2.threshold(inv, 0, 255, cv2.THRESH_BINARY | cv2.THRESH_OTSU)
        coords = np.column_stack(np.where(thresh > 0))
        if len(coords) > 200:
            rect = cv2.minAreaRect(coords)
            angle = rect[-1]
            if angle < -45:
                angle = -(90 + angle)
            else:
                angle = -angle
            if 0.35 <= abs(angle) <= 6.0:
                h, w = arr.shape[:2]
                center = (w // 2, h // 2)
                rot_mat = cv2.getRotationMatrix2D(center, angle, 1.0)
                arr = cv2.warpAffine(
                    arr,
                    rot_mat,
                    (w, h),
                    flags=cv2.INTER_CUBIC,
                    borderMode=cv2.BORDER_CONSTANT,
                    borderValue=(255, 255, 255),
                )

        # 2) Clean uneven gray paper background while preserving color channels (LAB L-channel)
        lab = cv2.cvtColor(arr, cv2.COLOR_RGB2LAB)
        l_ch, a_ch, b_ch = cv2.split(lab)

        # Estimate illumination background with large median/morphological kernel
        kernel_size = max(31, (min(arr.shape[:2]) // 24) | 1)
        bg = cv2.medianBlur(l_ch, min(kernel_size, 51))
        bg_safe = np.maximum(bg.astype(np.float32), 1.0)
        norm_l = np.clip((l_ch.astype(np.float32) / bg_safe) * 252.0, 0, 255).astype(np.uint8)

        # Gentle CLAHE + unsharp mask on luminance for crisp black ink
        clahe = cv2.createCLAHE(clipLimit=1.8, tileGridSize=(8, 8))
        l_enhanced = clahe.apply(norm_l)
        blur = cv2.GaussianBlur(l_enhanced, (0, 0), sigmaX=1.2)
        l_sharp = cv2.addWeighted(l_enhanced, 1.35, blur, -0.35, 0)

        # Snap very light paper pixels (>238) to crisp white while keeping text & art intact
        l_sharp = np.where(l_sharp > 238, 255, l_sharp).astype(np.uint8)

        merged = cv2.merge([l_sharp, a_ch, b_ch])
        out_rgb = cv2.cvtColor(merged, cv2.COLOR_LAB2RGB)
        from PIL import Image  # type: ignore

        return Image.fromarray(out_rgb)
    except Exception:
        try:
            from PIL import ImageEnhance, ImageOps  # type: ignore

            img = ImageOps.autocontrast(img_rgb, cutoff=1)
            img = ImageEnhance.Contrast(img).enhance(1.18)
            img = ImageEnhance.Sharpness(img).enhance(1.35)
            return img
        except Exception:
            return img_rgb


def _save_pil_image(pil_img: Any, output_path: str, fmt: str) -> Tuple[str, int, int]:
    img = pil_img.convert("RGB")
    width, height = img.size
    fmt_clean = fmt.lower().strip()
    if fmt_clean == "webp":
        try:
            img.save(output_path, format="WEBP", quality=92, method=4)
            return "image/webp", width, height
        except Exception:
            # Fallback to PNG if WebP encoder is unavailable
            png_path = output_path
            img.save(png_path, format="PNG", optimize=True)
            return "image/png", width, height
    img.save(output_path, format="PNG", optimize=True)
    return "image/png", width, height


def render_page_pypdfium2(
    input_path: str, output_path: str, page_num: int, dpi: int, enhance: bool, fmt: str
) -> Dict[str, Any]:
    import pypdfium2 as pdfium  # type: ignore

    pdf = pdfium.PdfDocument(input_path)
    try:
        total_pages = len(pdf)
        if total_pages <= 0:
            raise RuntimeError("PDF sahifalari topilmadi")
        safe_page = max(1, min(total_pages, page_num))
        page = pdf[safe_page - 1]
        scale = float(dpi) / 72.0
        bitmap = page.render(scale=scale, rotation=0)
        pil_img = bitmap.to_pil()
        if enhance:
            pil_img = _apply_scan_enhancement_pil(pil_img)
        mime, width, height = _save_pil_image(pil_img, output_path, fmt)
        return {
            "ok": True,
            "engine": "pypdfium2",
            "page": safe_page,
            "totalPages": total_pages,
            "dpi": dpi,
            "enhanced": enhance,
            "mimeType": mime,
            "width": width,
            "height": height,
        }
    finally:
        pdf.close()


def render_page_pymupdf(
    input_path: str, output_path: str, page_num: int, dpi: int, enhance: bool, fmt: str
) -> Dict[str, Any]:
    import fitz  # type: ignore

    doc = fitz.open(input_path)
    try:
        total_pages = len(doc)
        if total_pages <= 0:
            raise RuntimeError("PDF sahifalari topilmadi")
        safe_page = max(1, min(total_pages, page_num))
        page = doc[safe_page - 1]
        zoom = float(dpi) / 72.0
        mat = fitz.Matrix(zoom, zoom)
        pix = page.get_pixmap(matrix=mat, alpha=False, colorspace=fitz.csRGB)

        if _has_module("PIL"):
            from PIL import Image  # type: ignore

            pil_img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
            if enhance:
                pil_img = _apply_scan_enhancement_pil(pil_img)
            mime, width, height = _save_pil_image(pil_img, output_path, fmt)
        else:
            pix.save(output_path)
            mime, width, height = "image/png", pix.width, pix.height

        return {
            "ok": True,
            "engine": "pymupdf",
            "page": safe_page,
            "totalPages": total_pages,
            "dpi": dpi,
            "enhanced": enhance,
            "mimeType": mime,
            "width": width,
            "height": height,
        }
    finally:
        doc.close()


def _get_pdf_page_count_gs(input_path: str) -> int:
    gs_bin = shutil.which("gs")
    if not gs_bin:
        return 0
    cmd = [
        gs_bin,
        "-q",
        "-dNODISPLAY",
        "-dNOSAFER",
        "--permit-file-read=" + os.path.abspath(input_path),
        "-c",
        "(%s) (r) file runpdfbegin pdfpagecount = quit" % os.path.abspath(input_path).replace("\\", "/"),
    ]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=15, check=False)
        if proc.returncode == 0:
            for line in proc.stdout.strip().splitlines():
                line = line.strip()
                if line.isdigit():
                    return int(line)
    except Exception:
        pass
    return 0


def render_page_ghostscript(
    input_path: str, output_path: str, page_num: int, dpi: int, enhance: bool, fmt: str
) -> Dict[str, Any]:
    gs_bin = shutil.which("gs")
    if not gs_bin:
        raise RuntimeError("No server PDF rasterizer available (pypdfium2/pymupdf/gs missing)")

    total_pages = _get_pdf_page_count_gs(input_path)
    safe_page = max(1, min(total_pages, page_num)) if total_pages > 0 else max(1, page_num)

    # Render directly to lossless 24-bit RGB PNG via Ghostscript (handles JBIG2 & MRC cleanly)
    tmp_png = output_path if (fmt == "png" and not enhance) else output_path + ".raw.png"
    cmd = [
        gs_bin,
        "-q",
        "-dSAFER",
        "-dBATCH",
        "-dNOPAUSE",
        "-sDEVICE=png16m",
        f"-r{dpi}",
        "-dTextAlphaBits=4",
        "-dGraphicsAlphaBits=4",
        f"-dFirstPage={safe_page}",
        f"-dLastPage={safe_page}",
        f"-sOutputFile={tmp_png}",
        input_path,
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, timeout=35, check=False)
    if proc.returncode != 0 or not os.path.exists(tmp_png) or os.path.getsize(tmp_png) < 64:
        err_msg = (proc.stderr or proc.stdout or "Ghostscript render failed").strip()[:220]
        raise RuntimeError(err_msg)

    width = 0
    height = 0
    mime = "image/png"

    if _has_module("PIL"):
        from PIL import Image  # type: ignore

        with Image.open(tmp_png) as img:
            pil_img = img.convert("RGB")
            if enhance:
                pil_img = _apply_scan_enhancement_pil(pil_img)
            mime, width, height = _save_pil_image(pil_img, output_path, fmt)
        if tmp_png != output_path and os.path.exists(tmp_png):
            try:
                os.remove(tmp_png)
            except OSError:
                pass
    else:
        if tmp_png != output_path:
            shutil.move(tmp_png, output_path)
        # Read PNG IHDR width/height directly (bytes 16..24)
        try:
            with open(output_path, "rb") as f:
                hdr = f.read(24)
                if len(hdr) >= 24 and hdr[:8] == b"\x89PNG\r\n\x1a\n":
                    width = int.from_bytes(hdr[16:20], "big")
                    height = int.from_bytes(hdr[20:24], "big")
        except Exception:
            pass

    return {
        "ok": True,
        "engine": "ghostscript",
        "page": safe_page,
        "totalPages": total_pages or safe_page,
        "dpi": dpi,
        "enhanced": enhance and _has_module("PIL"),
        "mimeType": mime,
        "width": width,
        "height": height,
    }


def cmd_render(args: argparse.Namespace) -> Dict[str, Any]:
    input_path = os.path.abspath(args.input)
    output_path = os.path.abspath(args.output)
    if not os.path.isfile(input_path):
        return {"ok": False, "error": "Input PDF file does not exist"}

    dpi = max(120, min(300, int(args.dpi)))
    page_num = max(1, int(args.page))
    enhance = bool(int(args.enhance))
    fmt = "webp" if str(args.format).lower() == "webp" else "png"

    errors: List[str] = []
    if _has_module("pypdfium2"):
        try:
            return render_page_pypdfium2(input_path, output_path, page_num, dpi, enhance, fmt)
        except Exception as e:
            errors.append(f"pypdfium2: {e}")

    if _has_module("fitz"):
        try:
            return render_page_pymupdf(input_path, output_path, page_num, dpi, enhance, fmt)
        except Exception as e:
            errors.append(f"pymupdf: {e}")

    if shutil.which("gs"):
        try:
            return render_page_ghostscript(input_path, output_path, page_num, dpi, enhance, fmt)
        except Exception as e:
            errors.append(f"ghostscript: {e}")

    return {
        "ok": False,
        "error": "; ".join(errors) or "No PDF render backend installed",
        "engines": _detect_engines(),
    }


def cmd_meta(args: argparse.Namespace) -> Dict[str, Any]:
    input_path = os.path.abspath(args.input)
    if not os.path.isfile(input_path):
        return {"ok": False, "error": "Input PDF file does not exist"}

    if _has_module("pypdfium2"):
        try:
            import pypdfium2 as pdfium  # type: ignore

            pdf = pdfium.PdfDocument(input_path)
            try:
                return {
                    "ok": True,
                    "engine": "pypdfium2",
                    "totalPages": len(pdf),
                    "engines": _detect_engines(),
                }
            finally:
                pdf.close()
        except Exception:
            pass

    if _has_module("fitz"):
        try:
            import fitz  # type: ignore

            doc = fitz.open(input_path)
            try:
                return {
                    "ok": True,
                    "engine": "pymupdf",
                    "totalPages": len(doc),
                    "engines": _detect_engines(),
                }
            finally:
                doc.close()
        except Exception:
            pass

    total_gs = _get_pdf_page_count_gs(input_path)
    if total_gs > 0:
        return {
            "ok": True,
            "engine": "ghostscript",
            "totalPages": total_gs,
            "engines": _detect_engines(),
        }

    return {"ok": False, "error": "Unable to read PDF page count", "engines": _detect_engines()}


def cmd_extract_text(args: argparse.Namespace) -> Dict[str, Any]:
    input_path = os.path.abspath(args.input)
    if not os.path.isfile(input_path):
        return {"ok": False, "error": "Input PDF file does not exist"}

    p_start = max(1, int(args.page_start))
    p_end = max(p_start, int(args.page_end))
    # Cap range to at most 8 pages per request for low latency
    p_end = min(p_end, p_start + 7)
    pages_out: List[Dict[str, Any]] = []

    if _has_module("fitz"):
        try:
            import fitz  # type: ignore

            doc = fitz.open(input_path)
            try:
                total_pages = len(doc)
                for p in range(p_start, min(total_pages, p_end) + 1):
                    text = doc[p - 1].get_text("text") or ""
                    pages_out.append({"page": p, "text": text.strip()})
                return {
                    "ok": True,
                    "engine": "pymupdf",
                    "totalPages": total_pages,
                    "pages": pages_out,
                }
            finally:
                doc.close()
        except Exception:
            pass

    if _has_module("pypdfium2"):
        try:
            import pypdfium2 as pdfium  # type: ignore

            pdf = pdfium.PdfDocument(input_path)
            try:
                total_pages = len(pdf)
                for p in range(p_start, min(total_pages, p_end) + 1):
                    page = pdf[p - 1]
                    textpage = page.get_textpage()
                    text = textpage.get_text_range() or ""
                    pages_out.append({"page": p, "text": text.strip()})
                return {
                    "ok": True,
                    "engine": "pypdfium2",
                    "totalPages": total_pages,
                    "pages": pages_out,
                }
            finally:
                pdf.close()
        except Exception:
            pass

    # Ghostscript txtwrite fallback
    gs_bin = shutil.which("gs")
    if gs_bin:
        total_pages = _get_pdf_page_count_gs(input_path)
        for p in range(p_start, min(total_pages or p_end, p_end) + 1):
            with tempfile.NamedTemporaryFile(suffix=".txt", delete=False) as tf:
                tmp_txt = tf.name
            try:
                cmd = [
                    gs_bin,
                    "-q",
                    "-dSAFER",
                    "-dBATCH",
                    "-dNOPAUSE",
                    "-sDEVICE=txtwrite",
                    f"-dFirstPage={p}",
                    f"-dLastPage={p}",
                    f"-sOutputFile={tmp_txt}",
                    input_path,
                ]
                proc = subprocess.run(cmd, capture_output=True, text=True, timeout=15, check=False)
                text = ""
                if proc.returncode == 0 and os.path.exists(tmp_txt):
                    with open(tmp_txt, "r", encoding="utf-8", errors="ignore") as f:
                        text = f.read().strip()
                pages_out.append({"page": p, "text": text})
            finally:
                if os.path.exists(tmp_txt):
                    try:
                        os.remove(tmp_txt)
                    except OSError:
                        pass
        return {
            "ok": True,
            "engine": "ghostscript",
            "totalPages": total_pages or p_end,
            "pages": pages_out,
        }

    return {"ok": False, "error": "No PDF text extraction engine available", "pages": []}


def main() -> None:
    parser = argparse.ArgumentParser(description="BIS Hybrid HD PDF Renderer")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_render = sub.add_parser("render")
    p_render.add_argument("--input", required=True)
    p_render.add_argument("--output", required=True)
    p_render.add_argument("--page", type=int, default=1)
    p_render.add_argument("--dpi", type=int, default=200)
    p_render.add_argument("--enhance", type=int, default=0)
    p_render.add_argument("--format", default="webp")

    p_meta = sub.add_parser("meta")
    p_meta.add_argument("--input", required=True)

    p_text = sub.add_parser("extract-text")
    p_text.add_argument("--input", required=True)
    p_text.add_argument("--page-start", type=int, default=1)
    p_text.add_argument("--page-end", type=int, default=1)

    p_caps = sub.add_parser("capabilities")

    args = parser.parse_args()
    if args.cmd == "render":
        res = cmd_render(args)
    elif args.cmd == "meta":
        res = cmd_meta(args)
    elif args.cmd == "extract-text":
        res = cmd_extract_text(args)
    else:
        res = {"ok": True, "engines": _detect_engines()}

    print(json.dumps(res, ensure_ascii=False))
    sys.exit(0 if res.get("ok") else 1)


if __name__ == "__main__":
    main()
