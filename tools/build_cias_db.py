#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Construtor da Coletânea CIAs Animadas -> data/cias.db
Importa a Coletânea Crianças com Animação (clebim.pptx, slides 6..N) +
os louvores complementares ausentes da pasta LOUVORES CIAS (incluindo .ppt
previamente convertidos para .pptx), otimizando imagens/EMF/WMF/WDP,
preservando GIFs animados e convertendo animações PPTX para HTML5/CSS.
"""

import argparse
import datetime
import hashlib
import html as html_lib
import json
import os
import re
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unicodedata
import zipfile
import xml.etree.ElementTree as ET

NS = {
    'a': 'http://schemas.openxmlformats.org/drawingml/2006/main',
    'p': 'http://schemas.openxmlformats.org/presentationml/2006/main',
    'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
}
R_ID_ATTR = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'
R_EMBED_ATTR = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed'

IMGOPT_CS = r'''
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Windows.Media.Imaging;

class ImgOpt {
    static ImageCodecInfo GetJpegEncoder() {
        foreach (ImageCodecInfo c in ImageCodecInfo.GetImageEncoders()) {
            if (c.MimeType == "image/jpeg") return c;
        }
        return null;
    }

    static bool HasAlpha(Bitmap bmp) {
        int w = bmp.Width, h = bmp.Height;
        int stepX = Math.Max(1, w / 40);
        int stepY = Math.Max(1, h / 40);
        for (int y = 0; y < h; y += stepY) {
            for (int x = 0; x < w; x += stepX) {
                if (bmp.GetPixel(x, y).A < 250) return true;
            }
        }
        return false;
    }

    static byte[] EncodeJpeg(Bitmap bmp, long quality) {
        using (MemoryStream ms = new MemoryStream()) {
            ImageCodecInfo enc = GetJpegEncoder();
            EncoderParameters ep = new EncoderParameters(1);
            ep.Param[0] = new EncoderParameter(Encoder.Quality, quality);
            bmp.Save(ms, enc, ep);
            return ms.ToArray();
        }
    }

    static byte[] EncodePng(Bitmap bmp) {
        using (MemoryStream ms = new MemoryStream()) {
            bmp.Save(ms, ImageFormat.Png);
            return ms.ToArray();
        }
    }

    static byte[] QuantizePng8(Bitmap bmp) {
        // Reduz PNG 32-bit muito grande mantendo canal alpha em paleta adaptativa simples (posterizacao leve) ou redimensionamento
        int w = bmp.Width, h = bmp.Height;
        if (w <= 480 && h <= 480) return EncodePng(bmp);
        using (Bitmap smaller = ResizeMax(bmp, (int)(w * 0.72), (int)(h * 0.72), false)) {
            return EncodePng(smaller);
        }
    }

    static Bitmap RenderWdp(string path) {
        using (FileStream fs = new FileStream(path, FileMode.Open, FileAccess.Read)) {
            BitmapDecoder dec = BitmapDecoder.Create(fs, BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad);
            BitmapSource src = dec.Frames[0];
            PngBitmapEncoder png = new PngBitmapEncoder();
            png.Frames.Add(BitmapFrame.Create(src));
            using (MemoryStream ms = new MemoryStream()) {
                png.Save(ms);
                ms.Position = 0;
                using (Image tmp = Image.FromStream(ms)) {
                    return new Bitmap(tmp);
                }
            }
        }
    }

    static Bitmap ResizeMax(Image src, int maxW, int maxH, bool fillWhite) {
        int w = src.Width, h = src.Height;
        if (w <= 0 || h <= 0) return new Bitmap(64, 64);
        double ratio = Math.Min((double)maxW / w, (double)maxH / h);
        if (ratio > 1.0) ratio = 1.0;
        int nw = Math.Max(1, (int)Math.Round(w * ratio));
        int nh = Math.Max(1, (int)Math.Round(h * ratio));
        Bitmap dst = new Bitmap(nw, nh, PixelFormat.Format32bppArgb);
        using (Graphics g = Graphics.FromImage(dst)) {
            g.SmoothingMode = SmoothingMode.HighQuality;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            g.PixelOffsetMode = PixelOffsetMode.HighQuality;
            if (fillWhite) g.Clear(Color.White);
            else g.Clear(Color.Transparent);
            g.DrawImage(src, 0, 0, nw, nh);
        }
        return dst;
    }

    static Bitmap RenderMetafile(string path, int maxDim) {
        using (Metafile mf = new Metafile(path)) {
            int w = mf.Width, h = mf.Height;
            if (w <= 0 || h <= 0) { w = 512; h = 512; }
            double scale = Math.Min((double)maxDim / w, (double)maxDim / h);
            if (w < 256 && h < 256) scale = Math.Min((double)maxDim / w, (double)maxDim / h);
            int nw = Math.Max(32, Math.Min(maxDim, (int)Math.Round(w * scale)));
            int nh = Math.Max(32, Math.Min(maxDim, (int)Math.Round(h * scale)));
            Bitmap dst = new Bitmap(nw, nh, PixelFormat.Format32bppArgb);
            using (Graphics g = Graphics.FromImage(dst)) {
                g.SmoothingMode = SmoothingMode.HighQuality;
                g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                g.Clear(Color.Transparent);
                g.DrawImage(mf, 0, 0, nw, nh);
            }
            return dst;
        }
    }

    static int Main(string[] args) {
        if (args.Length < 2) return 1;
        string manifestPath = args[0];
        string outDir = args[1];
        Directory.CreateDirectory(outDir);
        string[] lines = File.ReadAllLines(manifestPath, System.Text.Encoding.UTF8);
        foreach (string line in lines) {
            if (string.IsNullOrWhiteSpace(line)) continue;
            string[] parts = line.Split('\t');
            if (parts.Length < 3) continue;
            string hash = parts[0];
            string inPath = parts[1];
            string ext = parts[2].ToLowerInvariant();
            string outMeta = Path.Combine(outDir, hash + ".meta");
            try {
                if (ext == ".gif" || ext == ".svg" || ext == ".wav") {
                    string dest = Path.Combine(outDir, hash + ext);
                    File.Copy(inPath, dest, true);
                    File.WriteAllText(outMeta, ext + "\t" + File.ReadAllBytes(dest).Length);
                    continue;
                }
                Bitmap bmp = null;
                try {
                    if (ext == ".emf" || ext == ".wmf") {
                        bmp = RenderMetafile(inPath, 760);
                    } else if (ext == ".wdp") {
                        using (Bitmap wbmp = RenderWdp(inPath)) {
                            bmp = ResizeMax(wbmp, 1024, 576, false);
                        }
                    } else {
                        using (Image img = Image.FromFile(inPath)) {
                            bmp = ResizeMax(img, 1024, 576, false);
                        }
                    }
                    bool alpha = HasAlpha(bmp);
                    byte[] pngBytes = EncodePng(bmp);
                    byte[] finalBytes = pngBytes;
                    string finalExt = ".png";
                    if (!alpha) {
                        byte[] jpgBytes = EncodeJpeg(bmp, 75L);
                        if (jpgBytes.Length < pngBytes.Length) {
                            finalBytes = jpgBytes;
                            finalExt = ".jpg";
                        }
                    } else if (pngBytes.Length > 280000) {
                        byte[] qBytes = QuantizePng8(bmp);
                        if (qBytes.Length < pngBytes.Length) {
                            finalBytes = qBytes;
                        }
                    }
                    if (ext == ".jpg" || ext == ".jpeg") {
                        byte[] origBytes = File.ReadAllBytes(inPath);
                        if (origBytes.Length < finalBytes.Length && bmp.Width <= 1024 && bmp.Height <= 576) {
                            finalBytes = origBytes;
                            finalExt = ".jpg";
                        }
                    } else if (ext == ".png") {
                        byte[] origBytes = File.ReadAllBytes(inPath);
                        if (origBytes.Length < finalBytes.Length && bmp.Width <= 1024 && bmp.Height <= 576) {
                            finalBytes = origBytes;
                            finalExt = ".png";
                        }
                    }
                    string dest = Path.Combine(outDir, hash + finalExt);
                    File.WriteAllBytes(dest, finalBytes);
                    File.WriteAllText(outMeta, finalExt + "\t" + finalBytes.Length);
                } finally {
                    if (bmp != null) bmp.Dispose();
                }
            } catch (Exception ex) {
                File.WriteAllText(outMeta, "ERR\t" + ex.Message);
            }
        }
        return 0;
    }
}
'''


def norm_search(s):
    if not s:
        return ''
    s = unicodedata.normalize('NFD', str(s).lower())
    s = ''.join(ch for ch in s if unicodedata.category(ch) != 'Mn')
    s = s.replace('ç', 'c')
    s = re.sub(r'[.,/#!$%^&*;:{}=\-_`~()\[\]"\'?¿!¡]', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()


def norm_match_title(s):
    s = unicodedata.normalize('NFD', str(s or '').lower())
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    s = re.sub(r'^\d+\s*[-–—.]\s*', '', s)
    s = re.sub(r'\(.*?\)', ' ', s)
    s = re.sub(r'[^a-z0-9]+', ' ', s).strip()
    return s


def tokens(s):
    return set(w for w in norm_match_title(s).split() if len(w) > 2)


def compile_imgopt(work_dir):
    fw = r'C:\Windows\Microsoft.NET\Framework64\v4.0.30319'
    csc = os.path.join(fw, 'csc.exe')
    wpf = os.path.join(fw, 'WPF')
    cs_path = os.path.join(work_dir, 'imgopt.cs')
    exe_path = os.path.join(work_dir, 'imgopt.exe')
    with open(cs_path, 'w', encoding='utf-8') as f:
        f.write(IMGOPT_CS)
    cmd = [
        csc, '/nologo', '/optimize+', f'/out:{exe_path}',
        f'/reference:{os.path.join(fw, "System.Drawing.dll")}',
        f'/reference:{os.path.join(wpf, "PresentationCore.dll")}',
        f'/reference:{os.path.join(wpf, "WindowsBase.dll")}',
        f'/reference:{os.path.join(fw, "System.Xaml.dll")}',
        cs_path
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f'Falha ao compilar imgopt.exe: {res.stdout}\n{res.stderr}')
    return exe_path


def resolve_rel_path(base_xml_path, target):
    if not target:
        return ''
    if target.startswith('/'):
        return target.lstrip('/')
    base_dir = posix_dirname(base_xml_path)
    parts = [p for p in (base_dir + '/' + target).split('/') if p and p != '.']
    stack = []
    for p in parts:
        if p == '..':
            if stack:
                stack.pop()
        else:
            stack.append(p)
    return '/'.join(stack)


def posix_dirname(p):
    idx = p.rfind('/')
    return p[:idx] if idx >= 0 else ''


def load_rels(z, xml_path):
    d = posix_dirname(xml_path)
    name = xml_path.split('/')[-1]
    rels_path = f'{d}/_rels/{name}.rels' if d else f'_rels/{name}.rels'
    rmap = {}
    if rels_path in z.namelist():
        rroot = ET.fromstring(z.read(rels_path))
        for rel in rroot:
            rmap[rel.attrib['Id']] = {
                'type': rel.attrib.get('Type', ''),
                'target': resolve_rel_path(xml_path, rel.attrib.get('Target', ''))
            }
    return rmap


def apply_color_mods(hex_color, clr_el):
    try:
        r = int(hex_color[0:2], 16)
        g = int(hex_color[2:4], 16)
        b = int(hex_color[4:6], 16)
    except Exception:
        return hex_color
    for child in list(clr_el):
        tag = child.tag.split('}')[-1]
        val = int(child.attrib.get('val', '100000')) / 100000.0
        if tag == 'lumMod':
            r = min(255, int(r * val))
            g = min(255, int(g * val))
            b = min(255, int(b * val))
        elif tag == 'lumOff':
            r = min(255, max(0, int(r + 255 * val)))
            g = min(255, max(0, int(g + 255 * val)))
            b = min(255, max(0, int(b + 255 * val)))
        elif tag == 'tint':
            r = min(255, int(r + (255 - r) * (1.0 - val)))
            g = min(255, int(g + (255 - g) * (1.0 - val)))
            b = min(255, int(b + (255 - b) * (1.0 - val)))
        elif tag == 'shade':
            r = max(0, int(r * val))
            g = max(0, int(g * val))
            b = max(0, int(b * val))
    return f'{r:02x}{g:02x}{b:02x}'


def parse_theme_colors(z, theme_path):
    defaults = {
        'dk1': '000000', 'lt1': 'ffffff', 'dk2': '1f497d', 'lt2': 'eeece1',
        'bg1': 'ffffff', 'tx1': '000000', 'bg2': 'eeece1', 'tx2': '1f497d',
        'accent1': '4f81bd', 'accent2': 'c0504d', 'accent3': '9bbb59',
        'accent4': '8064a2', 'accent5': '4bacc6', 'accent6': 'f79646'
    }
    if not theme_path or theme_path not in z.namelist():
        return defaults
    root = ET.fromstring(z.read(theme_path))
    scheme = root.find('.//a:clrScheme', NS)
    if scheme is None:
        return defaults
    out = dict(defaults)
    for child in list(scheme):
        cname = child.tag.split('}')[-1]
        sc = child.find('a:srgbClr', NS)
        sy = child.find('a:sysClr', NS)
        if sc is not None and 'val' in sc.attrib:
            out[cname] = sc.attrib['val']
        elif sy is not None and 'lastClr' in sy.attrib:
            out[cname] = sy.attrib['lastClr']
    return out


def resolve_color(fill_parent, theme_colors, clr_map=None):
    if fill_parent is None:
        return None, 1.0
    sc = fill_parent.find('a:srgbClr', NS)
    sch = fill_parent.find('a:schemeClr', NS)
    pr = fill_parent.find('a:prstClr', NS)
    el = sc if sc is not None else (sch if sch is not None else pr)
    if el is None:
        return None, 1.0
    hex_c = None
    if el is sc:
        hex_c = el.attrib.get('val', 'ffffff')
    elif el is sch:
        key = el.attrib.get('val', 'tx1')
        if clr_map and key in clr_map:
            key = clr_map[key]
        hex_c = theme_colors.get(key, 'ffffff')
    elif el is pr:
        pmap = {'black': '000000', 'white': 'ffffff', 'yellow': 'ffff00', 'red': 'ff0000', 'blue': '0000ff', 'green': '008000'}
        hex_c = pmap.get(el.attrib.get('val', ''), 'ffffff')
    alpha = 1.0
    a_el = el.find('a:alpha', NS)
    if a_el is not None and 'val' in a_el.attrib:
        alpha = max(0.0, min(1.0, int(a_el.attrib['val']) / 100000.0))
    hex_c = apply_color_mods(hex_c, el)
    return '#' + hex_c, alpha


def color_css(hex_c, alpha):
    if not hex_c:
        return None
    if alpha >= 0.99:
        return hex_c
    r = int(hex_c[1:3], 16)
    g = int(hex_c[3:5], 16)
    b = int(hex_c[5:7], 16)
    return f'rgba({r},{g},{b},{alpha:.2f})'


def parse_fill_css(sp_pr_or_bg, rels, theme_colors, clr_map, register_media):
    if sp_pr_or_bg is None:
        return ''
    if sp_pr_or_bg.find('a:noFill', NS) is not None:
        return ''
    sf = sp_pr_or_bg.find('a:solidFill', NS)
    if sf is not None:
        hc, al = resolve_color(sf, theme_colors, clr_map)
        c = color_css(hc, al)
        return f'background-color:{c};' if c else ''
    gf = sp_pr_or_bg.find('a:gradFill', NS)
    if gf is not None:
        gs_lst = gf.findall('.//a:gs', NS)
        stops = []
        for gs in gs_lst:
            pos = int(gs.attrib.get('pos', '0')) / 1000.0
            hc, al = resolve_color(gs, theme_colors, clr_map)
            c = color_css(hc, al) or '#000000'
            stops.append((pos, c))
        stops.sort(key=lambda x: x[0])
        if stops:
            lin = gf.find('a:lin', NS)
            ang = 90
            if lin is not None and 'ang' in lin.attrib:
                ang = (int(lin.attrib['ang']) / 60000.0 + 90) % 360
            s_css = ', '.join(f'{c} {p:.1f}%' for p, c in stops)
            return f'background:linear-gradient({ang:.0f}deg, {s_css});'
    bf = sp_pr_or_bg.find('a:blipFill', NS)
    if bf is not None:
        blip = bf.find('a:blip', NS)
        if blip is not None:
            rid = blip.attrib.get(R_EMBED_ATTR, '')
            tgt = rels.get(rid, {}).get('target', '')
            if tgt:
                h = register_media(tgt)
                if h:
                    return f"background-image:url('/api/db/asset?hash={h}');background-size:100% 100%;background-repeat:no-repeat;"
    return ''


def map_font_family(face):
    if not face:
        return "'Segoe UI', Arial, sans-serif"
    fl = face.lower()
    if 'comic' in fl:
        return "'Comic Sans MS', 'Trebuchet MS', cursive, sans-serif"
    if 'arial black' in fl:
        return "'Arial Black', Impact, sans-serif"
    if 'impact' in fl:
        return "Impact, 'Arial Black', sans-serif"
    if 'times' in fl or 'georgia' in fl:
        return "'Times New Roman', Georgia, serif"
    if 'courier' in fl:
        return "'Courier New', monospace"
    safe = face.replace("'", "")
    return f"'{safe}', 'Segoe UI', Arial, sans-serif"


def parse_timing(timing_el):
    """Extrai mapa spid -> { animClass, delayMs, durMs, dx, dy }."""
    if timing_el is None:
        return {}
    out = {}
    main_seq = None
    for ctn in timing_el.findall('.//p:cTn', NS):
        if ctn.attrib.get('nodeType') == 'mainSeq':
            main_seq = ctn
            break
    if main_seq is None:
        return out

    base_click_delay = 0
    # Percorre clickPars na sequencia principal
    ch_lst = main_seq.find('p:childTnLst', NS)
    if ch_lst is None:
        return out

    def extract_effects_from_tn(tn_node, start_delay_ms):
        local_dur = 500
        ctn = tn_node.find('p:cTn', NS)
        if ctn is None:
            return start_delay_ms
        ntype = ctn.attrib.get('nodeType', '')
        preset_id = ctn.attrib.get('presetID', '')
        preset_class = ctn.attrib.get('presetClass', '')
        preset_sub = ctn.attrib.get('presetSubtype', '')

        # Coleta spid alvo e efeitos filhos
        spids = []
        for sp_t in tn_node.findall('.//p:spTgt', NS):
            sid = sp_t.attrib.get('spid')
            if sid and sid not in spids:
                spids.append(sid)

        eff_class = None
        dur_ms = 550
        dx_pct, dy_pct = 0.0, 0.0

        ae = tn_node.find('.//p:animEffect', NS)
        am = tn_node.find('.//p:animMotion', NS)
        ar = tn_node.find('.//p:animRot', NS)
        asc = tn_node.find('.//p:animScale', NS)

        for dctn in tn_node.findall('.//p:cTn', NS):
            dval = dctn.attrib.get('dur', '')
            if dval.isdigit() and int(dval) > 50 and int(dval) < 10000:
                dur_ms = int(dval)
                break

        if preset_class == 'exit':
            eff_class = 'icm-anim-fadeOut'
        elif am is not None and 'path' in am.attrib:
            path_s = am.attrib['path']
            nums = re.findall(r'[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?', path_s)
            if len(nums) >= 4:
                x0, y0 = float(nums[0]), float(nums[1])
                x1, y1 = float(nums[-2]), float(nums[-1])
                dx_pct = (x1 - x0) * 100.0
                dy_pct = (y1 - y0) * 100.0
                eff_class = 'icm-anim-motion'
        elif ae is not None:
            flt = ae.attrib.get('filter', '').lower()
            if 'wipe(up)' in flt:
                eff_class = 'icm-anim-wipeUp'
            elif 'wipe(down)' in flt:
                eff_class = 'icm-anim-wipeDown'
            elif 'wipe(left)' in flt:
                eff_class = 'icm-anim-wipeLeft'
            elif 'wipe(right)' in flt:
                eff_class = 'icm-anim-wipeRight'
            elif 'fade' in flt:
                eff_class = 'icm-anim-fadeIn'
            else:
                eff_class = 'icm-anim-fadeIn'
        elif ar is not None:
            eff_class = 'icm-anim-spin'
        elif asc is not None or preset_id in ('23', '53'):
            eff_class = 'icm-anim-zoomIn'
        elif preset_id == '2':
            sub_map = {'1': 'icm-anim-flyTop', '2': 'icm-anim-flyRight', '4': 'icm-anim-flyBottom', '8': 'icm-anim-flyLeft'}
            eff_class = sub_map.get(preset_sub, 'icm-anim-flyBottom')
        elif preset_class == 'entr':
            eff_class = 'icm-anim-fadeIn'
        elif preset_class == 'emph':
            eff_class = 'icm-anim-pulse'

        if eff_class and spids:
            dly = min(3200, max(0, int(start_delay_ms)))
            for sid in spids:
                if sid not in out:
                    out[sid] = {
                        'class': eff_class,
                        'delay': dly,
                        'dur': dur_ms,
                        'dx': dx_pct,
                        'dy': dy_pct
                    }
            return start_delay_ms + min(dur_ms, 500)
        return start_delay_ms

    cur_delay = 0
    for click_par in list(ch_lst):
        # Cada clickPar contem grupos (withGroup/afterGroup) -> efeitos
        cl = click_par.find('p:cTn/p:childTnLst', NS)
        if cl is None:
            continue
        grp_delay = cur_delay
        for grp_par in list(cl):
            gctn = grp_par.find('p:cTn', NS)
            if gctn is None:
                continue
            gtype = gctn.attrib.get('nodeType', '')
            if gtype == 'afterGroup':
                grp_delay = min(3200, grp_delay + 250)
            gcl = gctn.find('p:childTnLst', NS)
            if gcl is None:
                grp_delay = extract_effects_from_tn(grp_par, grp_delay)
            else:
                for eff_par in list(gcl):
                    ectn = eff_par.find('p:cTn', NS)
                    if ectn is not None and ectn.attrib.get('nodeType') == 'afterEffect':
                        grp_delay = min(3200, grp_delay + 250)
                    grp_delay = extract_effects_from_tn(eff_par, grp_delay)
        cur_delay = min(3200, max(cur_delay + 220, grp_delay))
    return out


def parse_rich_slide(z, slide_path, slide_w_emu, slide_h_emu, theme_cache, register_media):
    sroot = ET.fromstring(z.read(slide_path))
    s_rels = load_rels(z, slide_path)

    # Localiza slideLayout e slideMaster
    layout_path = ''
    for rinfo in s_rels.values():
        if rinfo['type'].endswith('/slideLayout'):
            layout_path = rinfo['target']
            break
    layout_rels = load_rels(z, layout_path) if layout_path else {}
    master_path = ''
    for rinfo in layout_rels.values():
        if rinfo['type'].endswith('/slideMaster'):
            master_path = rinfo['target']
            break
    master_rels = load_rels(z, master_path) if master_path else {}

    theme_path = ''
    for rinfo in master_rels.values():
        if rinfo['type'].endswith('/theme'):
            theme_path = rinfo['target']
            break
    if theme_path not in theme_cache:
        theme_cache[theme_path] = parse_theme_colors(z, theme_path)
    theme_colors = theme_cache[theme_path]

    clr_map = {}
    if master_path and master_path in z.namelist():
        mroot = ET.fromstring(z.read(master_path))
        cmap_el = mroot.find('p:clrMap', NS)
        if cmap_el is not None:
            clr_map = dict(cmap_el.attrib)

    # Resolve Background: Slide -> Layout -> Master
    bg_css = ''
    bg_sources = [(sroot, s_rels)]
    if layout_path and layout_path in z.namelist():
        bg_sources.append((ET.fromstring(z.read(layout_path)), layout_rels))
    if master_path and master_path in z.namelist():
        bg_sources.append((ET.fromstring(z.read(master_path)), master_rels))

    for src_root, src_rels in bg_sources:
        bg_el = src_root.find('.//p:cSld/p:bg', NS)
        if bg_el is not None:
            bg_pr = bg_el.find('p:bgPr', NS)
            if bg_pr is not None:
                bg_css = parse_fill_css(bg_pr, src_rels, theme_colors, clr_map, register_media)
                if bg_css:
                    break
            bg_ref = bg_el.find('p:bgRef', NS)
            if bg_ref is not None:
                hc, al = resolve_color(bg_ref, theme_colors, clr_map)
                c = color_css(hc, al)
                if c:
                    bg_css = f'background-color:{c};'
                    break
    if not bg_css:
        bg_css = 'background-color:#0b1a3a;'

    slide_h_pt = max(100.0, slide_h_emu / 12700.0)
    pt_to_1080 = 1080.0 / slide_h_pt

    timing_map = parse_timing(sroot.find('.//p:timing', NS))

    sp_tree = sroot.find('.//p:cSld/p:spTree', NS)
    layers_html = []
    text_lines_collected = []

    def emit_xfrm_style(x, y, cx, cy, rot_deg, flip_h, flip_v):
        lp = (x / slide_w_emu) * 100.0
        tp = (y / slide_h_emu) * 100.0
        wp = (cx / slide_w_emu) * 100.0
        hp = (cy / slide_h_emu) * 100.0
        tr = []
        if abs(rot_deg) > 0.5:
            tr.append(f'rotate({rot_deg:.1f}deg)')
        if flip_h:
            tr.append('scaleX(-1)')
        if flip_v:
            tr.append('scaleY(-1)')
        tr_css = f'transform:{" ".join(tr)};' if tr else ''
        return f'position:absolute;left:{lp:.2f}%;top:{tp:.2f}%;width:{wp:.2f}%;height:{hp:.2f}%;{tr_css}'

    def walk_node(node, tx=0.0, ty=0.0, sx=1.0, sy=1.0):
        for ch in list(node):
            tag = ch.tag.split('}')[-1]
            if tag == 'grpSp':
                g_xf = ch.find('p:grpSpPr/a:xfrm', NS)
                if g_xf is not None:
                    goff = g_xf.find('a:off', NS)
                    gext = g_xf.find('a:ext', NS)
                    choff = g_xf.find('a:chOff', NS)
                    chext = g_xf.find('a:chExt', NS)
                    gx = float(goff.attrib.get('x', 0)) if goff is not None else 0.0
                    gy = float(goff.attrib.get('y', 0)) if goff is not None else 0.0
                    gcx = float(gext.attrib.get('cx', 1)) if gext is not None else 1.0
                    gcy = float(gext.attrib.get('cy', 1)) if gext is not None else 1.0
                    cx0 = float(choff.attrib.get('x', 0)) if choff is not None else 0.0
                    cy0 = float(choff.attrib.get('y', 0)) if choff is not None else 0.0
                    ccx = float(chext.attrib.get('cx', gcx)) if chext is not None else gcx
                    ccy = float(chext.attrib.get('cy', gcy)) if chext is not None else gcy
                    nsx = sx * (gcx / ccx if ccx else 1.0)
                    nsy = sy * (gcy / ccy if ccy else 1.0)
                    ntx = tx + gx * sx - cx0 * nsx
                    nty = ty + gy * sy - cy0 * nsy
                    walk_node(ch, ntx, nty, nsx, nsy)
                else:
                    walk_node(ch, tx, ty, sx, sy)
            elif tag == 'pic':
                nv = ch.find('.//p:cNvPr', NS)
                spid = nv.attrib.get('id', '') if nv is not None else ''
                xf = ch.find('p:spPr/a:xfrm', NS)
                if xf is None:
                    continue
                off = xf.find('a:off', NS)
                ext = xf.find('a:ext', NS)
                if off is None or ext is None:
                    continue
                x = tx + float(off.attrib.get('x', 0)) * sx
                y = ty + float(off.attrib.get('y', 0)) * sy
                cx = float(ext.attrib.get('cx', 0)) * sx
                cy = float(ext.attrib.get('cy', 0)) * sy
                if cx <= 0 or cy <= 0:
                    continue
                rot = int(xf.attrib.get('rot', '0')) / 60000.0
                fh = xf.attrib.get('flipH') == '1'
                fv = xf.attrib.get('flipV') == '1'

                blip = ch.find('p:blipFill/a:blip', NS)
                if blip is None:
                    blip = ch.find('.//a:blip', NS)
                if blip is None:
                    continue
                rid = blip.attrib.get(R_EMBED_ATTR, '')
                tgt = s_rels.get(rid, {}).get('target', '')
                if not tgt:
                    continue
                h = register_media(tgt)
                if not h:
                    continue

                base_style = emit_xfrm_style(x, y, cx, cy, rot, fh, fv)
                anim = timing_map.get(spid)
                anim_cls = ''
                anim_style = ''
                if anim:
                    anim_cls = ' ' + anim['class']
                    pic_dx_px = max(-1720.0, min(1720.0, anim['dx'] * 19.20))
                    pic_dy_px = max(-960.0, min(960.0, anim['dy'] * 10.80))
                    anim_style = f"--icm-delay:{anim['delay']}ms;--icm-dur:{anim['dur']}ms;--icm-dx:{pic_dx_px:.1f}px;--icm-dy:{pic_dy_px:.1f}px;"
                layers_html.append(
                    f'<img class="rich-el rich-pic{anim_cls}" data-spid="{html_lib.escape(spid)}" '
                    f'src="/api/db/asset?hash={h}" style="{base_style}{anim_style}object-fit:fill;" alt="">'
                )
            elif tag == 'sp':
                nv = ch.find('.//p:cNvPr', NS)
                spid = nv.attrib.get('id', '') if nv is not None else ''
                sp_pr = ch.find('p:spPr', NS)
                xf = sp_pr.find('a:xfrm', NS) if sp_pr is not None else None
                if xf is None:
                    continue
                off = xf.find('a:off', NS)
                ext = xf.find('a:ext', NS)
                if off is None or ext is None:
                    continue
                x = tx + float(off.attrib.get('x', 0)) * sx
                y = ty + float(off.attrib.get('y', 0)) * sy
                cx = float(ext.attrib.get('cx', 0)) * sx
                cy = float(ext.attrib.get('cy', 0)) * sy
                if cx <= 0 or cy <= 0:
                    continue
                rot = int(xf.attrib.get('rot', '0')) / 60000.0
                fh = xf.attrib.get('flipH') == '1'
                fv = xf.attrib.get('flipV') == '1'

                fill_css = parse_fill_css(sp_pr, s_rels, theme_colors, clr_map, register_media)
                prst = ''
                pg_el = sp_pr.find('a:prstGeom', NS) if sp_pr is not None else None
                if pg_el is not None:
                    prst = pg_el.attrib.get('prst', '')
                radius_css = ''
                if prst == 'ellipse':
                    radius_css = 'border-radius:50%;'
                elif prst == 'roundRect':
                    radius_css = 'border-radius:18px;'

                border_css = ''
                ln = sp_pr.find('a:ln', NS) if sp_pr is not None else None
                if ln is not None and ln.find('a:noFill', NS) is None:
                    lsf = ln.find('a:solidFill', NS)
                    if lsf is not None:
                        hc, al = resolve_color(lsf, theme_colors, clr_map)
                        bc = color_css(hc, al)
                        lw = max(1.0, (int(ln.attrib.get('w', '12700')) / 12700.0) * pt_to_1080)
                        if bc:
                            border_css = f'border:{lw:.1f}px solid {bc};'

                tx_body = ch.find('p:txBody', NS)
                p_htmls = []
                plain_ps = []
                v_align = 'flex-start'
                if tx_body is not None:
                    body_pr = tx_body.find('a:bodyPr', NS)
                    if body_pr is not None:
                        anc = body_pr.attrib.get('anchor', 't')
                        if anc == 'ctr':
                            v_align = 'center'
                        elif anc == 'b':
                            v_align = 'flex-end'

                    for p_el in tx_body.findall('a:p', NS):
                        p_pr = p_el.find('a:pPr', NS)
                        algn = p_pr.attrib.get('algn', 'l') if p_pr is not None else 'l'
                        talign = {'ctr': 'center', 'r': 'right', 'just': 'justify'}.get(algn, 'left')
                        def_rpr = p_pr.find('a:defRPr', NS) if p_pr is not None else None

                        runs_html = []
                        runs_txt = []
                        for node_c in list(p_el):
                            ct = node_c.tag.split('}')[-1]
                            if ct == 'br':
                                runs_html.append('<br>')
                                runs_txt.append('\n')
                            elif ct in ('r', 'fld'):
                                t_el = node_c.find('a:t', NS)
                                txt_val = t_el.text if (t_el is not None and t_el.text) else ''
                                if not txt_val:
                                    continue
                                runs_txt.append(txt_val)
                                rpr = node_c.find('a:rPr', NS)
                                sz_raw = (rpr.attrib.get('sz') if rpr is not None and 'sz' in rpr.attrib
                                          else (def_rpr.attrib.get('sz') if def_rpr is not None and 'sz' in def_rpr.attrib else '3200'))
                                pt = int(sz_raw) / 100.0
                                px_1080 = max(14.0, pt * pt_to_1080)

                                lat = rpr.find('a:latin', NS) if rpr is not None else None
                                face = lat.attrib.get('typeface', '') if lat is not None else ''
                                ff = map_font_family(face)

                                is_bold = (rpr is not None and rpr.attrib.get('b') == '1') or (def_rpr is not None and def_rpr.attrib.get('b') == '1')
                                is_ital = (rpr is not None and rpr.attrib.get('i') == '1') or (def_rpr is not None and def_rpr.attrib.get('i') == '1')
                                is_und = (rpr is not None and rpr.attrib.get('u', 'none') != 'none')

                                r_fill = rpr.find('a:solidFill', NS) if rpr is not None else None
                                if r_fill is None and def_rpr is not None:
                                    r_fill = def_rpr.find('a:solidFill', NS)
                                txt_color = '#ffffff'
                                if r_fill is not None:
                                    hc, al = resolve_color(r_fill, theme_colors, clr_map)
                                    txt_color = color_css(hc, al) or '#ffffff'

                                r_style = (
                                    f'font-size:{px_1080:.1f}px;'
                                    f'font-family:{ff};'
                                    f'color:{txt_color};'
                                    f'{"font-weight:bold;" if is_bold else ""}'
                                    f'{"font-style:italic;" if is_ital else ""}'
                                    f'{"text-decoration:underline;" if is_und else ""}'
                                )
                                runs_html.append(f'<span style="{r_style}">{html_lib.escape(txt_val)}</span>')

                        line_plain = ''.join(runs_txt).strip()
                        if line_plain:
                            plain_ps.append(line_plain)
                            p_htmls.append(f'<div style="width:100%;text-align:{talign};line-height:1.18;">{"".join(runs_html)}</div>')
                        elif runs_html:
                            p_htmls.append(f'<div style="width:100%;height:0.6em;"></div>')

                if not p_htmls and not fill_css and not border_css:
                    continue

                if plain_ps:
                    text_lines_collected.extend(plain_ps)

                lp = (x / slide_w_emu) * 100.0
                tp = (y / slide_h_emu) * 100.0
                wp = (cx / slide_w_emu) * 100.0
                hp = (cy / slide_h_emu) * 100.0
                has_txt_sp = bool(plain_ps)
                txt_joined = ' '.join(plain_ps)
                is_lyric_box = has_txt_sp and (len(txt_joined) >= 12 or wp >= 18.0)

                anim = dict(timing_map[spid]) if spid in timing_map else None
                if anim and has_txt_sp and anim['class'] == 'icm-anim-fadeOut':
                    anim['class'] = 'icm-anim-fadeIn'

                def clamp_box_inside(bl, bt, bw, bh):
                    bw = min(97.0, max(2.0, bw))
                    bh = min(97.0, max(2.0, bh))
                    if bl < 1.5:
                        bl = 1.5
                    if bt < 1.2:
                        bt = 1.2
                    if bl + bw > 98.5:
                        bl = max(1.5, 98.5 - bw)
                        if bl + bw > 98.5:
                            bw = 98.5 - bl
                    if bt + bh > 98.5:
                        bt = max(1.2, 98.5 - bh)
                        if bt + bh > 98.5:
                            bh = 98.5 - bt
                    return bl, bt, bw, bh

                dx_px = 0.0
                dy_px = 0.0
                if anim and anim['class'] == 'icm-anim-motion':
                    end_l = lp + anim['dx']
                    end_t = tp + anim['dy']
                    starts_on_screen = (-2.0 <= lp <= 96.0) and (lp + wp <= 104.0) and (-2.0 <= tp <= 96.0) and (tp + hp <= 104.0)
                    ends_off_screen = (end_l < 0.0) or (end_l + wp > 100.5) or (end_t < 0.0) or (end_t + hp > 100.5)
                    if is_lyric_box:
                        if starts_on_screen and ends_off_screen:
                            lp, tp, wp, hp = clamp_box_inside(lp, tp, wp, hp)
                            anim['class'] = 'icm-anim-fadeIn'
                        else:
                            end_l, end_t, wp, hp = clamp_box_inside(end_l, end_t, wp, hp)
                            dx_px = (end_l - lp) * 19.20
                            dy_px = (end_t - tp) * 10.80
                    else:
                        dx_px = max(-1720.0, min(1720.0, anim['dx'] * 19.20))
                        dy_px = max(-960.0, min(960.0, anim['dy'] * 10.80))
                elif has_txt_sp:
                    lp, tp, wp, hp = clamp_box_inside(lp, tp, wp, hp)

                tr = []
                if abs(rot) > 0.5:
                    tr.append(f'rotate({rot:.1f}deg)')
                if fh:
                    tr.append('scaleX(-1)')
                if fv:
                    tr.append('scaleY(-1)')
                tr_css = f'transform:{" ".join(tr)};' if tr else ''
                base_style = f'position:absolute;left:{lp:.2f}%;top:{tp:.2f}%;width:{wp:.2f}%;height:{hp:.2f}%;{tr_css}'

                anim_cls = ''
                anim_style = ''
                if anim:
                    anim_cls = ' ' + anim['class']
                    anim_style = f"--icm-delay:{anim['delay']}ms;--icm-dur:{anim['dur']}ms;--icm-dx:{dx_px:.1f}px;--icm-dy:{dy_px:.1f}px;"
                shadow_css = 'text-shadow:0 3px 10px rgba(0,0,0,0.85),0 0 4px rgba(0,0,0,0.9);' if (p_htmls and not fill_css) else ''
                inner_html = ''.join(p_htmls)
                box_css = f'display:flex;flex-direction:column;justify-content:{v_align};padding:6px 12px;box-sizing:border-box;overflow-wrap:break-word;overflow:visible;'
                layers_html.append(
                    f'<div class="rich-el rich-sp{anim_cls}" data-spid="{html_lib.escape(spid)}" '
                    f'style="{base_style}{fill_css}{border_css}{radius_css}{shadow_css}{box_css}{anim_style}">{inner_html}</div>'
                )

    if sp_tree is not None:
        walk_node(sp_tree)

    raw_text = '\n'.join(text_lines_collected)
    # Remove linhas decorativas minúsculas tipo "!!!" na coleta de legenda/busca
    clean_meta_lines = [l.strip() for l in text_lines_collected if re.search(r'[A-Za-zÀ-ÿ0-9]', l)]
    meta_html = f'<div class="rich-lyrics-meta" style="display:none">{"<br>".join(html_lib.escape(l) for l in clean_meta_lines)}</div>'

    stage_html = (
        f'<div class="rich-slide-canvas" style="position:relative;width:1920px;height:1080px;overflow:hidden;{bg_css}">'
        + ''.join(layers_html)
        + meta_html
        + '</div>'
    )
    return {
        'raw_text': raw_text,
        'rendered_html': stage_html
    }


def extract_clebim_hymns(clebim_path, register_media_factory):
    hymns = []
    with zipfile.ZipFile(clebim_path, 'r') as z:
        all_slides = sorted(
            [n for n in z.namelist() if n.startswith('ppt/slides/slide') and n.endswith('.xml')],
            key=lambda s: int(s.split('slide')[-1].split('.')[0])
        )
        total_slides = len(all_slides)
        prs = ET.fromstring(z.read('ppt/presentation.xml'))
        sld_sz = prs.find('.//p:sldSz', NS)
        sw = float(sld_sz.attrib.get('cx', 12192000)) if sld_sz is not None else 12192000.0
        sh = float(sld_sz.attrib.get('cy', 6858000)) if sld_sz is not None else 6858000.0

        # Indice nos slides 1 a 5
        by_start = {}
        for snum in range(1, 6):
            rname = f'ppt/slides/_rels/slide{snum}.xml.rels'
            sname = f'ppt/slides/slide{snum}.xml'
            if sname not in z.namelist() or rname not in z.namelist():
                continue
            rmap = {rel.attrib['Id']: rel.attrib.get('Target', '') for rel in ET.fromstring(z.read(rname))}
            root = ET.fromstring(z.read(sname))
            for p in root.findall('.//a:p', NS):
                txt_parts, hl_targets = [], set()
                for r in p.findall('.//a:r', NS):
                    t_el = r.find('a:t', NS)
                    if t_el is not None and t_el.text:
                        txt_parts.append(t_el.text)
                    hl = r.find('.//a:hlinkClick', NS)
                    if hl is not None:
                        rid = hl.attrib.get(R_ID_ATTR, '')
                        m = re.search(r'slide(\d+)\.xml', rmap.get(rid, ''))
                        if m:
                            hl_targets.add(int(m.group(1)))
                txt = ''.join(txt_parts).strip()
                if txt and hl_targets:
                    by_start.setdefault(sorted(hl_targets)[0], txt)

        starts = sorted(by_start.items())
        theme_cache = {}
        reg_fn = register_media_factory(z)

        for idx, (start_slide, title) in enumerate(starts):
            end_slide = (starts[idx + 1][0] - 1) if (idx + 1 < len(starts)) else total_slides
            parsed_slides = []
            for snum in range(start_slide, end_slide + 1):
                sp = f'ppt/slides/slide{snum}.xml'
                if sp not in z.namelist():
                    continue
                ps = parse_rich_slide(z, sp, sw, sh, theme_cache, reg_fn)
                parsed_slides.append(ps)
            if not parsed_slides:
                continue
            hymns.append({
                'uid': f'cia-2027:clebim:{idx + 1:03d}',
                'number': '',
                'title': title.strip(),
                'source': 'cia-clebim-pptx',
                'slides': parsed_slides
            })
    return hymns


def extract_standalone_pptx(pptx_path, idx_num, register_media_factory):
    with zipfile.ZipFile(pptx_path, 'r') as z:
        all_slides = sorted(
            [n for n in z.namelist() if n.startswith('ppt/slides/slide') and n.endswith('.xml')],
            key=lambda s: int(s.split('slide')[-1].split('.')[0])
        )
        prs = ET.fromstring(z.read('ppt/presentation.xml'))
        sld_sz = prs.find('.//p:sldSz', NS)
        sw = float(sld_sz.attrib.get('cx', 12192000)) if sld_sz is not None else 12192000.0
        sh = float(sld_sz.attrib.get('cy', 6858000)) if sld_sz is not None else 6858000.0
        theme_cache = {}
        reg_fn = register_media_factory(z)
        parsed_slides = []
        for sp in all_slides:
            ps = parse_rich_slide(z, sp, sw, sh, theme_cache, reg_fn)
            if ps['raw_text'].strip() or '<img ' in ps['rendered_html']:
                parsed_slides.append(ps)
        if not parsed_slides:
            return None
        title = os.path.splitext(os.path.basename(pptx_path))[0].strip()
        return {
            'uid': f'cia-2027:extra:{idx_num:03d}',
            'number': '',
            'title': title,
            'source': 'cia-avulso-pptx',
            'slides': parsed_slides
        }


def create_cias_schema(conn):
    conn.executescript("""
    PRAGMA journal_mode = DELETE;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE app_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );

    CREATE TABLE collections (
        id INTEGER PRIMARY KEY,
        slug TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        edition TEXT,
        is_primary INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
    );

    CREATE TABLE hymns (
        id INTEGER PRIMARY KEY,
        collection_id INTEGER NOT NULL,
        uid TEXT UNIQUE NOT NULL,
        number TEXT,
        title TEXT NOT NULL,
        norm_title TEXT NOT NULL,
        slide_count INTEGER NOT NULL DEFAULT 0,
        has_chorus INTEGER NOT NULL DEFAULT 0,
        has_final INTEGER NOT NULL DEFAULT 0,
        has_repeats INTEGER NOT NULL DEFAULT 0,
        is_custom_edited INTEGER NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'system',
        sort_order INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE
    );

    CREATE TABLE hymn_slides (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        hymn_id INTEGER NOT NULL,
        slide_index INTEGER NOT NULL,
        slide_role TEXT NOT NULL DEFAULT 'rich',
        slide_label TEXT,
        raw_text TEXT NOT NULL,
        rendered_html TEXT NOT NULL,
        annotations_json TEXT NOT NULL DEFAULT '[]',
        updated_at TEXT NOT NULL,
        FOREIGN KEY (hymn_id) REFERENCES hymns(id) ON DELETE CASCADE
    );

    CREATE TABLE collection_assets (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        collection_id INTEGER NOT NULL,
        asset_type TEXT NOT NULL,
        name TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        sort_order INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE
    );

    CREATE TABLE media_assets (
        hash TEXT PRIMARY KEY,
        mime_type TEXT NOT NULL,
        ext TEXT NOT NULL,
        data BLOB NOT NULL
    );

    CREATE INDEX idx_hymns_collection_order ON hymns(collection_id, sort_order);
    CREATE INDEX idx_hymns_norm_title ON hymns(norm_title);
    CREATE INDEX idx_slides_hymn_order ON hymn_slides(hymn_id, slide_index);
    """)


def fix_meta_html_br(rendered_html):
    """Converte &lt;br&gt; escapados dentro de .rich-lyrics-meta em <br> reais."""
    def _rep(m):
        return m.group(1) + re.sub(r'&lt;\s*br\s*/?\s*&gt;', '<br>', m.group(2), flags=re.IGNORECASE) + '</div>'
    return re.sub(r'(<div class="rich-lyrics-meta"[^>]*>)([\s\S]*?)</div>', _rep, rendered_html or '')


def split_cias_db(src_db_path, out_part1, out_part2):
    src = sqlite3.connect(src_db_path)
    try:
        cols = src.execute("SELECT id, slug, name, edition, is_primary, sort_order, updated_at FROM collections").fetchall()
        hymns = src.execute(
            "SELECT id, collection_id, uid, number, title, norm_title, slide_count, has_chorus, has_final, has_repeats, is_custom_edited, source, sort_order, updated_at "
            "FROM hymns ORDER BY sort_order ASC, id ASC"
        ).fetchall()
        slides_by_hymn = {}
        hashes_by_hymn = {}
        for row in src.execute("SELECT hymn_id, slide_index, slide_role, slide_label, raw_text, rendered_html, annotations_json, updated_at FROM hymn_slides ORDER BY hymn_id ASC, slide_index ASC"):
            hid = row[0]
            fixed_html = fix_meta_html_br(row[5])
            slides_by_hymn.setdefault(hid, []).append((row[1], row[2], row[3], row[4], fixed_html, row[6], row[7]))
            for hm in re.findall(r'/api/db/asset\?hash=([a-fA-F0-9]{16,64})', fixed_html):
                hashes_by_hymn.setdefault(hid, set()).add(hm.lower())

        asset_sizes = dict(src.execute("SELECT hash, length(data) FROM media_assets").fetchall())
        all_assets = dict((r[0], (r[1], r[2], r[3])) for r in src.execute("SELECT hash, mime_type, ext, data FROM media_assets"))

        # Balanceia as 2 partes pelo volume de mídias referenciadas por cada hino
        part1_hymns, part2_hymns = [], []
        p1_hashes, p2_hashes = set(), set()
        p1_bytes, p2_bytes = 0, 0
        for h in hymns:
            hid = h[0]
            h_hashes = hashes_by_hymn.get(hid, set())
            add1 = sum(asset_sizes.get(x, 0) for x in h_hashes if x not in p1_hashes)
            add2 = sum(asset_sizes.get(x, 0) for x in h_hashes if x not in p2_hashes)
            if p1_bytes + add1 <= p2_bytes + add2:
                part1_hymns.append(h)
                p1_hashes |= h_hashes
                p1_bytes += add1
            else:
                part2_hymns.append(h)
                p2_hashes |= h_hashes
                p2_bytes += add2

        now = datetime.datetime.now(datetime.timezone.utc).isoformat()
        results = []
        for out_path, h_list, h_hashes in [(out_part1, part1_hymns, p1_hashes), (out_part2, part2_hymns, p2_hashes)]:
            tmp = out_path + '.tmp'
            if os.path.exists(tmp):
                os.remove(tmp)
            os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
            dst = sqlite3.connect(tmp)
            create_cias_schema(dst)
            dst.executemany(
                "INSERT INTO collections (id, slug, name, edition, is_primary, sort_order, updated_at) VALUES (?,?,?,?,?,?,?)",
                cols
            )
            slide_cnt = 0
            for h in h_list:
                dst.execute(
                    "INSERT INTO hymns (id, collection_id, uid, number, title, norm_title, slide_count, has_chorus, has_final, has_repeats, is_custom_edited, source, sort_order, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    h
                )
                for sl in slides_by_hymn.get(h[0], []):
                    dst.execute(
                        "INSERT INTO hymn_slides (hymn_id, slide_index, slide_role, slide_label, raw_text, rendered_html, annotations_json, updated_at) VALUES (?,?,?,?,?,?,?,?)",
                        (h[0], sl[0], sl[1], sl[2], sl[3], sl[4], sl[5], sl[6])
                    )
                    slide_cnt += 1
            for ah in sorted(h_hashes):
                if ah in all_assets:
                    mt, ext, blob = all_assets[ah]
                    dst.execute("INSERT INTO media_assets (hash, mime_type, ext, data) VALUES (?,?,?,?)", (ah, mt, ext, sqlite3.Binary(blob)))
            dst.executemany("INSERT INTO app_meta (key, value) VALUES (?, ?)", [
                ('schema_version', '2'),
                ('total_hymns', str(len(h_list))),
                ('total_slides', str(slide_cnt)),
                ('total_assets', str(len(h_hashes))),
                ('updated_at', now),
            ])
            dst.commit()
            dst.execute("VACUUM")
            dst.close()
            if os.path.exists(out_path):
                os.remove(out_path)
            os.replace(tmp, out_path)
            sz = os.path.getsize(out_path)
            results.append((out_path, sz, len(h_list), slide_cnt, len(h_hashes)))
        return results
    finally:
        src.close()


def main():
    parser = argparse.ArgumentParser(description='Gera e particiona banco de Coletânea CIAs animada e otimizada.')
    parser.add_argument('--cias-dir', default='LOUVORES CIAS')
    parser.add_argument('--converted-dir', default='', help='Pasta com .ppt convertidos previamente para .pptx')
    parser.add_argument('--out', default=os.path.join('data', 'cias.db'))
    parser.add_argument('--split-only', action='store_true', help='Corrige metadados e divide --out em cias_part1.db e cias_part2.db')
    args = parser.parse_args()

    if args.split_only:
        out_dir = os.path.dirname(os.path.abspath(args.out))
        p1 = os.path.join(out_dir, 'cias_part1.db')
        p2 = os.path.join(out_dir, 'cias_part2.db')
        res = split_cias_db(args.out, p1, p2)
        for path, sz, hc, sc, ac in res:
            print(f"PART: {path} -> {sz:,} bytes ({sz/1024/1024:.2f} MB) | hymns={hc} | slides={sc} | assets={ac}")
        return 0

    if not args.converted_dir:
        raise ValueError('--converted-dir é obrigatório quando --split-only não é usado.')

    work_dir = tempfile.mkdtemp(prefix='icm_cias_build_')
    raw_dir = os.path.join(work_dir, 'raw')
    opt_dir = os.path.join(work_dir, 'opt')
    os.makedirs(raw_dir, exist_ok=True)
    os.makedirs(opt_dir, exist_ok=True)

    try:
        imgopt_exe = compile_imgopt(work_dir)
        media_registry = {}  # raw_sha1 -> { ext, raw_path }

        def register_media_factory(z):
            def register(internal_path):
                if internal_path not in z.namelist():
                    return None
                ext = os.path.splitext(internal_path)[1].lower()
                if ext == '.wav':
                    return None
                raw_bytes = z.read(internal_path)
                h = hashlib.sha1(raw_bytes).hexdigest()
                if h not in media_registry:
                    rpath = os.path.join(raw_dir, h + ext)
                    with open(rpath, 'wb') as f:
                        f.write(raw_bytes)
                    media_registry[h] = {'ext': ext, 'raw_path': rpath}
                return h
            return register

        clebim_path = os.path.join(args.cias_dir, 'Coletânea Crianças com animação - clebim.pptx')
        hymns = extract_clebim_hymns(clebim_path, register_media_factory)
        clebim_titles = {norm_match_title(h['title']) for h in hymns}

        # Lista arquivos complementares ausentes do clebim
        standalone = [
            f for f in sorted(os.listdir(args.cias_dir))
            if not f.startswith('~$')
            and f not in ('Coletânea Crianças com animação - clebim.pptx', 'Coletanea-CIA-2018_sem-animacao.pptx')
            and f.lower().endswith(('.ppt', '.pptx'))
        ]
        by_norm = {}
        for fn in standalone:
            nb = norm_match_title(os.path.splitext(fn)[0])
            ext = os.path.splitext(fn)[1].lower()
            if nb not in by_norm or (ext == '.pptx' and os.path.splitext(by_norm[nb])[1].lower() == '.ppt'):
                by_norm[nb] = fn

        # Normaliza também duplicatas sutis conhecidas
        seen_norms = set(clebim_titles)
        extra_idx = 1
        for nb, fn in sorted(by_norm.items()):
            matched = False
            t_nb = tokens(nb)
            for cn in seen_norms:
                if not cn or not nb:
                    continue
                if nb == cn or (len(nb) >= 10 and (nb in cn or cn in nb)):
                    matched = True
                    break
                tc = tokens(cn)
                if t_nb and tc and len(t_nb) >= 3 and len(t_nb & tc) / max(len(t_nb), len(tc)) >= 0.8:
                    matched = True
                    break
            if matched:
                continue
            seen_norms.add(nb)

            if fn.lower().endswith('.pptx'):
                p_in = os.path.join(args.cias_dir, fn)
            else:
                base = os.path.splitext(fn)[0]
                p_in = os.path.join(args.converted_dir, base + '.pptx')
            if not os.path.exists(p_in):
                continue
            ext_h = extract_standalone_pptx(p_in, extra_idx, register_media_factory)
            if ext_h:
                hymns.append(ext_h)
                extra_idx += 1

        # Otimiza todas as mídias coletadas com imgopt.exe
        manifest_path = os.path.join(work_dir, 'manifest.txt')
        with open(manifest_path, 'w', encoding='utf-8') as mf:
            for h, info in media_registry.items():
                mf.write(f"{h}\t{info['raw_path']}\t{info['ext']}\n")

        res = subprocess.run([imgopt_exe, manifest_path, opt_dir], capture_output=True, text=True)
        if res.returncode != 0:
            raise RuntimeError(f'imgopt erro: {res.stdout}\n{res.stderr}')

        mime_map = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml'}
        optimized_assets = {}
        err_count = 0
        for h in media_registry:
            meta_p = os.path.join(opt_dir, h + '.meta')
            if not os.path.exists(meta_p):
                err_count += 1
                continue
            meta_txt = open(meta_p, encoding='utf-8').read().strip()
            if meta_txt.startswith('ERR\t'):
                err_count += 1
                continue
            o_ext, _ = meta_txt.split('\t', 1)
            asset_p = os.path.join(opt_dir, h + o_ext)
            if os.path.exists(asset_p):
                optimized_assets[h] = (o_ext, mime_map.get(o_ext, 'application/octet-stream'), open(asset_p, 'rb').read())

        # Escreve data/cias.db (IDs a partir de 100000 para zero colisão com coletanea.db)
        tmp_db = args.out + '.tmp'
        if os.path.exists(tmp_db):
            os.remove(tmp_db)
        os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
        conn = sqlite3.connect(tmp_db)
        create_cias_schema(conn)
        cur = conn.cursor()
        now = datetime.datetime.now(datetime.timezone.utc).isoformat()

        col_id = 1001
        cur.execute(
            "INSERT INTO collections (id, slug, name, edition, is_primary, sort_order, updated_at) VALUES (?, ?, ?, ?, 0, 1, ?)",
            (col_id, 'coletanea-cias-animada', 'Coletânea CIAs (Animada)', 'cias-2027', now)
        )

        total_slides = 0
        for h_idx, h_obj in enumerate(hymns):
            hid = 100001 + h_idx
            slides = h_obj['slides']
            cur.execute(
                """INSERT INTO hymns (
                    id, collection_id, uid, number, title, norm_title,
                    slide_count, has_chorus, has_final, has_repeats,
                    is_custom_edited, source, sort_order, updated_at
                ) VALUES (?, ?, ?, '', ?, ?, ?, 0, 0, 0, 0, ?, ?, ?)""",
                (hid, col_id, h_obj['uid'], h_obj['title'], norm_search(h_obj['title']), len(slides), h_obj['source'], h_idx, now)
            )
            for s_idx, sl in enumerate(slides):
                cur.execute(
                    """INSERT INTO hymn_slides (
                        hymn_id, slide_index, slide_role, slide_label,
                        raw_text, rendered_html, annotations_json, updated_at
                    ) VALUES (?, ?, 'rich', 'Animado', ?, ?, '{"mode":"rich"}', ?)""",
                    (hid, s_idx, sl['raw_text'], sl['rendered_html'], now)
                )
                total_slides += 1

        for h, (o_ext, mime, data_bytes) in optimized_assets.items():
            cur.execute(
                "INSERT INTO media_assets (hash, mime_type, ext, data) VALUES (?, ?, ?, ?)",
                (h, mime, o_ext, sqlite3.Binary(data_bytes))
            )

        cur.executemany("INSERT INTO app_meta (key, value) VALUES (?, ?)", [
            ('schema_version', '2'),
            ('total_hymns', str(len(hymns))),
            ('total_slides', str(total_slides)),
            ('total_assets', str(len(optimized_assets))),
            ('updated_at', now),
        ])
        conn.commit()
        conn.execute("VACUUM")
        conn.close()

        if os.path.exists(args.out):
            os.remove(args.out)
        os.replace(tmp_db, args.out)
        raw_total = sum(os.path.getsize(v['raw_path']) for v in media_registry.values())
        opt_total = sum(len(v[2]) for v in optimized_assets.values())
        print(f"OK: {args.out} gerado ({os.path.getsize(args.out):,} bytes / {os.path.getsize(args.out)/1024/1024:.2f} MB)")
        print(f"    Louvores CIAs: {len(hymns)} | Slides: {total_slides}")
        print(f"    Mídias únicas: {len(optimized_assets)} (erros={err_count}) | Bruto={raw_total/1024/1024:.2f} MB -> Otimizado={opt_total/1024/1024:.2f} MB")
        out_dir = os.path.dirname(os.path.abspath(args.out))
        res_parts = split_cias_db(args.out, os.path.join(out_dir, 'cias_part1.db'), os.path.join(out_dir, 'cias_part2.db'))
        for path, sz, hc, sc, ac in res_parts:
            print(f"    PART: {path} -> {sz:,} bytes ({sz/1024/1024:.2f} MB) | hymns={hc} | slides={sc} | assets={ac}")
        return 0
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)


if __name__ == '__main__':
    sys.exit(main())
