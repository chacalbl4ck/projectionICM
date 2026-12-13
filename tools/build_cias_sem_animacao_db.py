#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Gera data/cias_sem_animacao.db a partir de
LOUVORES CIAS/Coletanea-CIA-2018_sem-animacao.pptx (241 louvores sem animação,
com separação por slides, CORO, FINAL, chaves BIS/2X..6X/[H]/[M]).
"""

import argparse
import datetime
import html as html_lib
import json
import os
import re
import sqlite3
import sys
import xml.etree.ElementTree as ET
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_hymn_db

NS = build_hymn_db.NS
P_NS = NS['p']
A_NS = NS['a']
R_ID = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'
HEADER_RE = re.compile(r'^0*(\d{1,3})\s*[–—\-]\s*(.+)$')


def iter_shapes_with_xfrm(container, tx=0.0, ty=0.0, sx=1.0, sy=1.0):
    """Itera recursivamente <p:sp> e <p:grpSp> compondo transformações de grupo em EMU."""
    if container is None:
        return
    for child in list(container):
        tag = child.tag.split('}')[-1]
        if tag == 'sp':
            sp_pr = child.find('p:spPr', NS)
            xfrm = sp_pr.find('a:xfrm', NS) if sp_pr is not None else None
            x, y, cx, cy = 0.0, 0.0, 0.0, 0.0
            if xfrm is not None:
                off = xfrm.find('a:off', NS)
                ext = xfrm.find('a:ext', NS)
                if off is not None:
                    x = float(off.attrib.get('x', 0))
                    y = float(off.attrib.get('y', 0))
                if ext is not None:
                    cx = float(ext.attrib.get('cx', 0))
                    cy = float(ext.attrib.get('cy', 0))
            prst_el = sp_pr.find('a:prstGeom', NS) if sp_pr is not None else None
            if prst_el is None and sp_pr is not None and sp_pr.find('a:custGeom', NS) is not None:
                prst = 'custGeom'
            else:
                prst = prst_el.attrib.get('prst', '') if prst_el is not None else ''
            yield child, int(round(tx + x * sx)), int(round(ty + y * sy)), int(round(cx * sx)), int(round(cy * sy)), prst
        elif tag == 'grpSp':
            grp_pr = child.find('p:grpSpPr', NS)
            xfrm = grp_pr.find('a:xfrm', NS) if grp_pr is not None else None
            if xfrm is None:
                yield from iter_shapes_with_xfrm(child, tx, ty, sx, sy)
                continue
            off = xfrm.find('a:off', NS)
            ext = xfrm.find('a:ext', NS)
            ch_off = xfrm.find('a:chOff', NS)
            ch_ext = xfrm.find('a:chExt', NS)
            gx = float(off.attrib.get('x', 0)) if off is not None else 0.0
            gy = float(off.attrib.get('y', 0)) if off is not None else 0.0
            gcx = float(ext.attrib.get('cx', 1)) if ext is not None else 1.0
            gcy = float(ext.attrib.get('cy', 1)) if ext is not None else 1.0
            cx0 = float(ch_off.attrib.get('x', 0)) if ch_off is not None else 0.0
            cy0 = float(ch_off.attrib.get('y', 0)) if ch_off is not None else 0.0
            ccx = float(ch_ext.attrib.get('cx', gcx)) if ch_ext is not None else gcx
            ccy = float(ch_ext.attrib.get('cy', gcy)) if ch_ext is not None else gcy
            nsx = sx * (gcx / ccx if ccx else 1.0)
            nsy = sy * (gcy / ccy if ccy else 1.0)
            ntx = tx + (gx - cx0 * (gcx / ccx if ccx else 1.0)) * sx
            nty = ty + (gy - cy0 * (gcy / ccy if ccy else 1.0)) * sy
            yield from iter_shapes_with_xfrm(child, ntx, nty, nsx, nsy)


def parse_cia_plain_slide(xml_bytes):
    root = ET.fromstring(xml_bytes)
    sp_tree = root.find('.//p:cSld/p:spTree', NS)
    shapes = []
    for sp, x, y, cx, cy, prst in iter_shapes_with_xfrm(sp_tree):
        paras = build_hymn_db.extract_paragraphs(sp)
        non_empty = [p for p in paras if p['plain']]
        joined = ' '.join(p['plain'].split() and ' '.join(p['plain'].split()) for p in non_empty).strip()
        shapes.append({
            'x': x, 'y': y, 'cx': cx, 'cy': cy,
            'y2': y + cy, 'x2': x + cx,
            'prst': prst, 'paras': paras,
            'non_empty': non_empty, 'joined': joined
        })

    header_num = None
    header_title = None
    braces = []
    rep_labels = []
    lyric_shapes = []

    for sh in shapes:
        joined = sh['joined']
        up = joined.upper()
        # Ignora botão de retorno ao índice (ÍNDICE / INDICE)
        if up in ('ÍNDICE', 'INDICE') and (sh['y'] > 5000000 or sh['x'] > 8500000 or sh['cx'] < 3000000):
            continue
        if sh['prst'] in ('rightBrace', 'leftBrace', 'custGeom') and not joined:
            braces.append(sh)
            continue

        # Detecta barra de título numerada ("01- MEU DEUS, MEU PAI" ou 2 linhas)
        m_hdr = HEADER_RE.match(joined)
        if m_hdr and (sh['y'] < 1300000 or sh['y'] > 5500000 or len(sh['non_empty']) <= 2):
            header_num = int(m_hdr.group(1))
            header_title = re.sub(r'\s+', ' ', m_hdr.group(2)).strip()
            continue

        if len(sh['non_empty']) == 1 and build_hymn_db.LABEL_RE.match(joined) and sh['cx'] < 3500000:
            rep_labels.append(sh)
            continue

        if sh['non_empty']:
            lyric_shapes.append(sh)

    if not lyric_shapes:
        return {
            'header_num': header_num, 'header_title': header_title,
            'role': 'verse', 'label': '', 'raw_text': '', 'html': '', 'annotations': []
        }

    lyric_shapes.sort(key=lambda s: (s['y'], s['x']))
    all_para_entries = []
    for sh in lyric_shapes:
        p_list = sh['paras']
        cnt = max(1, len(p_list))
        step = (sh['cy'] / cnt) if sh['cy'] > 0 else 500000
        for pi, p in enumerate(p_list):
            clean_p = dict(p)
            clean_p['plain'] = re.sub(r'\s+', ' ', clean_p['plain']).strip()
            p_y1 = sh['y'] + pi * step
            p_y2 = sh['y'] + (pi + 1) * step
            all_para_entries.append({'para': clean_p, 'y1': p_y1, 'y2': p_y2, 'yc': (p_y1 + p_y2) / 2.0})

    while all_para_entries and not all_para_entries[0]['para']['plain']:
        all_para_entries.pop(0)
    while all_para_entries and not all_para_entries[-1]['para']['plain']:
        all_para_entries.pop()

    # Emparelha chaves (rightBrace/custGeom) com etiquetas (BIS, 2X..6X)
    paired_annotations = []
    used_label_ids = set()
    for br in sorted(braces, key=lambda b: b['y']):
        b_yc = (br['y'] + br['y2']) / 2.0
        best_lbl = None
        best_dist = 10**12
        for li, lb in enumerate(rep_labels):
            if li in used_label_ids:
                continue
            l_yc = (lb['y'] + lb['y2']) / 2.0
            dist = abs(l_yc - b_yc)
            if dist < best_dist:
                best_dist = dist
                best_lbl = (li, lb)
        lbl_text = 'BIS'
        if best_lbl is not None and best_dist < 1800000:
            used_label_ids.add(best_lbl[0])
            lbl_text = best_lbl[1]['joined']

        matched_nonempty_indices = []
        nonempty_pos = 0
        for entry in all_para_entries:
            if not entry['para']['plain']:
                continue
            tol = max(80000.0, (entry['y2'] - entry['y1']) * 0.18)
            if (br['y'] - tol) <= entry['yc'] <= (br['y2'] + tol):
                matched_nonempty_indices.append(nonempty_pos)
            nonempty_pos += 1

        if matched_nonempty_indices:
            kind, clean_lbl = build_hymn_db.canonical_annotation_kind(lbl_text)
            paired_annotations.append({
                'kind': kind,
                'label': clean_lbl,
                'lineStart': matched_nonempty_indices[0],
                'lineEnd': matched_nonempty_indices[-1],
                'small': (matched_nonempty_indices[-1] - matched_nonempty_indices[0] + 1) <= 2
            })

    clean_lines_raw = []
    clean_lines_html = []
    for entry in all_para_entries:
        p = entry['para']
        if not p['plain']:
            continue
        clean_lines_raw.append(p['plain'])
        run_html = ''.join(
            build_hymn_db.format_run_html(re.sub(r'\s+', ' ', txt), clr, bold, italic)
            for txt, clr, bold, italic in p['runs']
        ).strip()
        clean_lines_html.append(run_html or html_lib.escape(p['plain']))

    role = 'verse'
    slide_label = ''
    if clean_lines_raw:
        first_up = clean_lines_raw[0].upper().strip()
        if first_up.startswith('CORO') or first_up.startswith('REFRÃO'):
            role = 'chorus'
            slide_label = 'CORO'
        elif first_up.startswith('FINAL:') or first_up == 'FINAL':
            role = 'final'
            slide_label = 'FINAL'
        elif first_up.startswith('INSTRUMENTO'):
            role = 'instrumental'
            slide_label = 'INSTRUMENTOS'
        elif any(l.upper().strip().startswith('FINAL:') for l in clean_lines_raw):
            role = 'final'
            slide_label = 'FINAL'

    dedup_anns = []
    last_end = -1
    for ann in sorted(paired_annotations, key=lambda a: (a['lineStart'], a['lineEnd'])):
        if ann['lineStart'] <= last_end:
            continue
        dedup_anns.append(ann)
        last_end = ann['lineEnd']

    rendered_html = build_hymn_db.build_slide_html_from_lines(clean_lines_html, dedup_anns)
    return {
        'header_num': header_num,
        'header_title': header_title,
        'role': role,
        'label': slide_label,
        'raw_text': '\n'.join(clean_lines_raw),
        'html': rendered_html,
        'annotations': dedup_anns
    }


def extract_sem_animacao_hymns(pptx_path):
    with zipfile.ZipFile(pptx_path, 'r') as z:
        names = set(z.namelist())
        total_slides = len([n for n in names if n.startswith('ppt/slides/slide') and n.endswith('.xml')])

        # Localiza o slide inicial de cada louvor numerado (01..241) a partir do slide 6
        starts = []
        for snum in range(6, total_slides + 1):
            sp = f'ppt/slides/slide{snum}.xml'
            if sp not in names:
                continue
            ps = parse_cia_plain_slide(z.read(sp))
            if ps['header_num'] is not None and ps['header_title']:
                starts.append((snum, ps['header_num'], ps['header_title']))

        starts.sort(key=lambda x: x[0])
        hymns = []
        for idx, (start_slide, hnum, htitle) in enumerate(starts):
            end_slide = (starts[idx + 1][0] - 1) if (idx + 1 < len(starts)) else total_slides
            parsed_slides = []
            for snum in range(start_slide, end_slide + 1):
                sp = f'ppt/slides/slide{snum}.xml'
                if sp not in names:
                    continue
                ps = parse_cia_plain_slide(z.read(sp))
                if ps['raw_text'].strip():
                    parsed_slides.append(ps)
            if not parsed_slides:
                continue
            num_str = f'{hnum:03d}'
            hymns.append({
                'uid': f'cia-sem-animacao:{num_str}',
                'number': str(hnum),
                'title': f'{num_str} - {htitle}',
                'source': 'pptx-cia-sem-animacao',
                'slides': parsed_slides
            })
        return hymns


def build_db(pptx_path, out_db):
    hymns = extract_sem_animacao_hymns(pptx_path)
    if not hymns:
        raise RuntimeError('Nenhum louvor encontrado no PPTX sem animação.')

    tmp_db = out_db + '.tmp'
    if os.path.exists(tmp_db):
        os.remove(tmp_db)
    os.makedirs(os.path.dirname(os.path.abspath(out_db)), exist_ok=True)

    conn = sqlite3.connect(tmp_db)
    conn.executescript("""
    PRAGMA foreign_keys = ON;
    CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE collections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slug TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        edition TEXT,
        is_primary INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
    );
    CREATE TABLE hymns (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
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
        slide_role TEXT NOT NULL DEFAULT 'verse',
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
    CREATE INDEX idx_hymns_collection_order ON hymns(collection_id, sort_order);
    CREATE INDEX idx_hymns_norm_title ON hymns(norm_title);
    CREATE INDEX idx_hymns_number ON hymns(number);
    CREATE INDEX idx_slides_hymn_order ON hymn_slides(hymn_id, slide_index);
    """)

    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    col_id = 1002
    conn.execute(
        "INSERT INTO collections (id, slug, name, edition, is_primary, sort_order, updated_at) VALUES (?, ?, ?, ?, 0, 2, ?)",
        (col_id, 'coletanea-cias-sem-animacao', 'Coletânea CIAs (Sem Animação)', 'cias-2018', now)
    )

    total_slides = 0
    total_chorus = 0
    total_final = 0
    total_repeats = 0
    for idx, h in enumerate(hymns):
        hid = 150001 + idx
        slides = h['slides']
        h_ch = 1 if any(s['role'] == 'chorus' for s in slides) else 0
        h_fin = 1 if any(s['role'] == 'final' for s in slides) else 0
        h_rep = 1 if any(len(s['annotations']) > 0 for s in slides) else 0
        total_chorus += h_ch
        total_final += h_fin
        total_repeats += h_rep
        conn.execute(
            """INSERT INTO hymns (
                id, collection_id, uid, number, title, norm_title,
                slide_count, has_chorus, has_final, has_repeats,
                is_custom_edited, source, sort_order, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)""",
            (hid, col_id, h['uid'], h['number'], h['title'], build_hymn_db.normalize_search_text(h['title']),
             len(slides), h_ch, h_fin, h_rep, h['source'], idx, now)
        )
        for s_idx, s in enumerate(slides):
            conn.execute(
                """INSERT INTO hymn_slides (
                    hymn_id, slide_index, slide_role, slide_label,
                    raw_text, rendered_html, annotations_json, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (hid, s_idx, s['role'], s['label'], s['raw_text'], s['html'], json.dumps(s['annotations'], ensure_ascii=False), now)
            )
            total_slides += 1

    conn.executemany("INSERT INTO app_meta (key, value) VALUES (?, ?)", [
        ('schema_version', '1'),
        ('edition', 'cias-2018'),
        ('total_hymns', str(len(hymns))),
        ('total_slides', str(total_slides)),
        ('updated_at', now),
    ])
    conn.commit()
    conn.execute("VACUUM")
    conn.close()

    if os.path.exists(out_db):
        os.remove(out_db)
    os.replace(tmp_db, out_db)
    sz = os.path.getsize(out_db)
    print(f"OK: {out_db} gerado ({sz:,} bytes / {sz/1024/1024:.2f} MB)")
    print(f"    Louvores: {len(hymns)} | Slides: {total_slides} | CORO: {total_chorus} | FINAL: {total_final} | Repetições/Chaves: {total_repeats}")
    return 0


def main():
    parser = argparse.ArgumentParser(description='Gera data/cias_sem_animacao.db a partir do PPTX sem animação.')
    parser.add_argument('--pptx', default=os.path.join('LOUVORES CIAS', 'Coletanea-CIA-2018_sem-animacao.pptx'))
    parser.add_argument('--out', default=os.path.join('data', 'cias_sem_animacao.db'))
    args = parser.parse_args()
    return build_db(args.pptx, args.out)


if __name__ == '__main__':
    sys.exit(main())
