#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Conversor e Migrador de Acervo -> SQLite (data/coletanea.db)
Importa exclusivamente a Coletânea Principal (Edição 2027 PPTX) com separação
por louvor, slides individuais e anotações gráficas (BIS, CORO, FINAL, 2X..6X, [H], [M]).
"""

import argparse
import datetime
import html as html_lib
import json
import os
import re
import sqlite3
import sys
import unicodedata
import zipfile
import xml.etree.ElementTree as ET

NS = {
    'a': 'http://schemas.openxmlformats.org/drawingml/2006/main',
    'p': 'http://schemas.openxmlformats.org/presentationml/2006/main',
    'r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
}

LABEL_RE = re.compile(r'^(BIS|\(?\d+\s*[Xx]\)?|\[[HMhm]{1,3}\]|H|M|CORO|FINAL:?|VAR[ÕO]ES|SERVAS|TODOS)$', re.I)
TITLE_NUM_RE = re.compile(r'^0*(\d{1,4})\s*[–—\-]\s*(.+)$')
LITURGICAL_LINE_RE = re.compile(r'^(CORO|REFR[ÃA]O|FINAL|INSTRUMENTO|BIS|\(?\d+\s*[Xx]\)?|\[?[HM]{1,3}\]?|VAR[ÕO]ES|SERVAS|TODOS)\b', re.I)


def normalize_search_text(text):
    if not text:
        return ''
    s = unicodedata.normalize('NFD', str(text).lower())
    s = ''.join(ch for ch in s if unicodedata.category(ch) != 'Mn')
    s = s.replace('ç', 'c')
    s = re.sub(r'[.,/#!$%^&*;:{}=\-_`~()\[\]"\'?¿!¡]', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()


def canonical_annotation_kind(label):
    up = re.sub(r'[()\s]+', '', str(label or '').upper())
    if up == 'BIS':
        return 'bis', 'BIS'
    m = re.match(r'^(\d+)X$', up)
    if m:
        return f'{m.group(1)}x', f'{m.group(1)}X'
    if '[H]' in str(label).upper():
        return 'h', '[H]'
    if '[M]' in str(label).upper():
        return 'm', '[M]'
    clean = str(label or '').strip()
    return 'custom', clean or 'BIS'


def build_slide_html_from_lines(lines_html, annotations):
    """Monta rendered_html compatível com view.html/css/view.css preservando todas as chaves."""
    anns = list(annotations or [])
    if not lines_html:
        return '<div class="verse-container"><div class="verse-text"></div></div>'

    if not anns:
        return (
            '<div class="verse-container">'
            f'<div class="verse-text">{"<br>".join(lines_html)}</div>'
            '</div>'
        )

    anns.sort(key=lambda a: (int(a.get('lineStart', 0)), int(a.get('lineEnd', len(lines_html) - 1))))
    n = len(lines_html)
    out_parts = []
    idx = 0
    for ann in anns:
        start = max(idx, min(n - 1, int(ann.get('lineStart', 0))))
        end = max(start, min(n - 1, int(ann.get('lineEnd', n - 1))))
        if start > idx:
            before = '<br>'.join(lines_html[idx:start])
            if before.strip():
                out_parts.append(f'<div class="lyric-plain-block">{before}</div>')

        kind = str(ann.get('kind') or ann.get('type') or 'bis').lower()
        label = str(ann.get('label') or kind.upper())
        small_suffix = '-small' if ann.get('small') else ''
        inner = '<br>'.join(lines_html[start:end + 1])

        if kind in ('h', 'm') or kind == 'custom':
            safe_lbl = html_lib.escape(label, quote=True)
            cls = f'chave-custom chave-voice-{html_lib.escape(kind, quote=True)}'
            out_parts.append(f'<blockquote class="{cls}" data-rep="{safe_lbl}">{inner}</blockquote>')
        elif kind == 'bis':
            out_parts.append(f'<blockquote class="chave-bis{small_suffix}" data-rep="BIS">{inner}</blockquote>')
        elif re.match(r'^[2-6]x$', kind):
            out_parts.append(f'<blockquote class="chaves-{kind}{small_suffix}" data-rep="{kind.upper()}">{inner}</blockquote>')
        else:
            safe_lbl = html_lib.escape(label, quote=True)
            out_parts.append(f'<blockquote class="chave-custom" data-rep="{safe_lbl}">{inner}</blockquote>')

        idx = end + 1

    if idx < n:
        tail = '<br>'.join(lines_html[idx:n])
        if tail.strip():
            out_parts.append(f'<div class="lyric-plain-block">{tail}</div>')

    return (
        '<div class="verse-container">'
        f'<div class="verse-text">{"".join(out_parts)}</div>'
        '</div>'
    )


def get_shape_box(sp):
    off = sp.find('.//a:xfrm/a:off', NS)
    ext = sp.find('.//a:xfrm/a:ext', NS)
    x = int(off.attrib['x']) if off is not None and 'x' in off.attrib else 0
    y = int(off.attrib['y']) if off is not None and 'y' in off.attrib else 0
    cx = int(ext.attrib['cx']) if ext is not None and 'cx' in ext.attrib else 0
    cy = int(ext.attrib['cy']) if ext is not None and 'cy' in ext.attrib else 0
    pg = sp.find('.//a:prstGeom', NS)
    prst = pg.attrib.get('prst', '') if pg is not None else ('custGeom' if sp.find('.//a:custGeom', NS) is not None else '')
    return x, y, cx, cy, prst


def extract_paragraphs(sp):
    paras = []
    for p in sp.findall('.//a:p', NS):
        runs = []
        for r in p.findall('./a:r', NS):
            t_el = r.find('a:t', NS)
            txt = t_el.text if (t_el is not None and t_el.text) else ''
            if not txt:
                continue
            r_pr = r.find('a:rPr', NS)
            clr = ''
            italic = False
            bold = False
            if r_pr is not None:
                italic = r_pr.attrib.get('i') == '1'
                bold = r_pr.attrib.get('b') == '1'
                sf = r_pr.find('.//a:srgbClr', NS)
                if sf is not None:
                    clr = sf.attrib.get('val', '').upper()
            runs.append((txt, clr, bold, italic))
        plain = ''.join(r[0] for r in runs).strip()
        paras.append({'plain': plain, 'runs': runs})
    return paras


def format_run_html(txt, clr, bold, italic):
    esc = html_lib.escape(txt.strip()) if False else html_lib.escape(txt)
    if clr in ('FFFF66', 'FFFF00', 'FDE910'):
        tag = f'<font color="yellow">{esc}</font>'
        if italic:
            tag = f'<i>{tag}</i>'
        if bold:
            tag = f'<b>{tag}</b>'
        return tag
    if clr in ('00FF00', '33FF33'):
        return f'<i><font color="#00ff00">{esc}</font></i>'
    if italic and bold:
        return f'<b><i>{esc}</i></b>'
    if italic:
        return f'<i>{esc}</i>'
    if bold:
        return f'<b>{esc}</b>'
    return esc


def parse_slide_from_xml(xml_bytes, expected_number_str=None):
    root = ET.fromstring(xml_bytes)
    shapes = []
    for sp in root.findall('.//p:sp', NS):
        x, y, cx, cy, prst = get_shape_box(sp)
        paras = extract_paragraphs(sp)
        non_empty = [p for p in paras if p['plain']]
        joined = ' '.join(p['plain'] for p in non_empty).strip()
        shapes.append({
            'x': x, 'y': y, 'cx': cx, 'cy': cy,
            'y2': y + cy, 'x2': x + cx,
            'prst': prst, 'paras': paras,
            'non_empty': non_empty, 'joined': joined
        })

    # Detecta e separa cabeçalho do hino, botão "Índice", chaves e etiquetas de repetição
    header_title = None
    braces = []
    rep_labels = []
    candidates = []

    for sh in shapes:
        joined = sh['joined']
        if re.match(r'^[ÍI]NDICE$', joined.strip(), re.I) and (sh['y'] > 5000000 or sh['x'] > 8500000 or sh['cx'] < 3000000):
            continue
        if sh['prst'] in ('rightBrace', 'custGeom') and not joined:
            braces.append(sh)
            continue

        # Caixa flutuante de etiqueta de repetição (BIS, 2X, [H], [M], etc.)
        if len(sh['non_empty']) == 1 and LABEL_RE.match(joined) and sh['cx'] < 3500000:
            rep_labels.append(sh)
            continue

        if sh['non_empty']:
            candidates.append(sh)

    lyric_shapes = []
    for sh in candidates:
        joined = sh['joined']
        is_gold_yellow = any(
            clr in ('DCCC67', 'DCCD74', 'FFFF00', 'FFFF66', 'FFC000')
            for p in sh['non_empty'] for _, clr, _, _ in p['runs']
        )

        # Barra de título numerada
        if len(sh['non_empty']) <= 2 and TITLE_NUM_RE.match(joined):
            if is_gold_yellow or sh['y'] < 1150000 or sh['y'] > 5500000:
                header_title = joined
                continue

        # Caixa separada de título não numerado no topo (ex: Louvores Avulsos) ou rodapé dourado
        if len(candidates) >= 2 and len(sh['non_empty']) <= 2 and not LITURGICAL_LINE_RE.match(joined):
            is_top_hdr = (sh['y'] < 1150000 and sh['cy'] < 1600000)
            is_bot_hdr = (sh['y'] > 5500000 and sh['cy'] < 1300000 and is_gold_yellow)
            if is_top_hdr or is_bot_hdr:
                if not header_title:
                    header_title = joined
                continue

        lyric_shapes.append(sh)

    # Caso algum hino tenha título na primeira linha da própria caixa principal
    if not lyric_shapes:
        return {'title_found': header_title, 'role': 'verse', 'label': '', 'raw_text': '', 'html': '', 'annotations': []}

    # Ordena caixas de letra de cima para baixo
    lyric_shapes.sort(key=lambda s: (s['y'], s['x']))
    main_sh = lyric_shapes[0]

    # Extrai eventuais linhas de título misturadas ao início (raro)
    paras = main_sh['paras']
    # Se outra caixa de letra existir (ex: continuação na mesma tela), anexa preservando altura relativa
    all_para_entries = []
    for sh in lyric_shapes:
        p_list = sh['paras']
        cnt = max(1, len(p_list))
        step = (sh['cy'] / cnt) if sh['cy'] > 0 else 500000
        for pi, p in enumerate(p_list):
            p_y1 = sh['y'] + pi * step
            p_y2 = sh['y'] + (pi + 1) * step
            all_para_entries.append({'para': p, 'y1': p_y1, 'y2': p_y2, 'yc': (p_y1 + p_y2) / 2.0})

    # Verifica se a primeira linha não vazia é título de hino ainda não capturado
    if header_title is None:
        for idx_p, entry in enumerate(all_para_entries):
            pl = entry['para']['plain']
            if not pl:
                continue
            if TITLE_NUM_RE.match(pl) and any(clr in ('DCCC67', 'DCCD74') for _, clr, _, _ in entry['para']['runs']):
                header_title = pl
                all_para_entries.pop(idx_p)
            break

    # Remove linhas vazias extras no início/fim mas preserva índices intermediários durante mapeamento das chaves
    while all_para_entries and not all_para_entries[0]['para']['plain']:
        all_para_entries.pop(0)
    while all_para_entries and not all_para_entries[-1]['para']['plain']:
        all_para_entries.pop()

    # Emparelha cada rightBrace/custGeom com sua etiqueta mais próxima no eixo Y
    paired_annotations = []
    used_label_ids = set()
    braces_sorted = sorted(braces, key=lambda b: b['y'])
    for br in braces_sorted:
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

        # Encontra exatamente quais parágrafos não vazios estão dentro de [br.y, br.y2]
        matched_nonempty_indices = []
        nonempty_pos = 0
        for entry in all_para_entries:
            if not entry['para']['plain']:
                continue
            # Sobreposição vertical significativa ou centro dentro da chave (tolerância de 15% de linha)
            tol = (entry['y2'] - entry['y1']) * 0.18
            if (br['y'] - tol) <= entry['yc'] <= (br['y2'] + tol):
                matched_nonempty_indices.append(nonempty_pos)
            nonempty_pos += 1

        if matched_nonempty_indices:
            kind, clean_lbl = canonical_annotation_kind(lbl_text)
            paired_annotations.append({
                'kind': kind,
                'label': clean_lbl,
                'lineStart': matched_nonempty_indices[0],
                'lineEnd': matched_nonempty_indices[-1],
                'small': (matched_nonempty_indices[-1] - matched_nonempty_indices[0] + 1) <= 2
            })

    # Constrói lista final de linhas não vazias + HTML inline limpo (preserving blank stanza marker? Wait: keep each visible line clean)
    clean_lines_raw = []
    clean_lines_html = []
    for entry in all_para_entries:
        p = entry['para']
        if not p['plain']:
            continue
        clean_lines_raw.append(p['plain'])
        run_html = ''.join(format_run_html(txt, clr, bold, italic) for txt, clr, bold, italic in p['runs']).strip()
        clean_lines_html.append(run_html or html_lib.escape(p['plain']))

    # Classifica o papel do slide (coro / final / instrumental / estrofe)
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

    # Mescla anotações que se sobrepõem parcialmente mantendo ordem limpa
    dedup_anns = []
    last_end = -1
    for ann in sorted(paired_annotations, key=lambda a: (a['lineStart'], a['lineEnd'])):
        if ann['lineStart'] <= last_end:
            continue
        dedup_anns.append(ann)
        last_end = ann['lineEnd']

    rendered_html = build_slide_html_from_lines(clean_lines_html, dedup_anns)
    raw_text = '\n'.join(clean_lines_raw)
    return {
        'title_found': header_title,
        'role': role,
        'label': slide_label,
        'raw_text': raw_text,
        'html': rendered_html,
        'annotations': dedup_anns
    }


def parse_pptx_collection(pptx_path):
    with zipfile.ZipFile(pptx_path, 'r') as z:
        names = set(z.namelist())
        all_slides = sorted(
            [n for n in names if n.startswith('ppt/slides/slide') and n.endswith('.xml')],
            key=lambda s: int(s.split('slide')[-1].split('.')[0])
        )
        total_slides = len(all_slides)

        # Extrai mapa exato do Slide 1 (índice de numeração -> slide inicial)
        rels1 = ET.fromstring(z.read('ppt/slides/_rels/slide1.xml.rels'))
        rmap1 = {rel.attrib['Id']: rel.attrib.get('Target', '') for rel in rels1}
        r1 = ET.fromstring(z.read('ppt/slides/slide1.xml'))
        starts = []
        for p in r1.findall('.//a:p', NS):
            for r in p.findall('.//a:r', NS):
                hl = r.find('.//a:hlinkClick', NS)
                if hl is None:
                    continue
                rid = hl.attrib.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id', '')
                tgt = rmap1.get(rid, '')
                txt = ''.join(t.text or '' for t in r.findall('a:t', NS)).strip()
                m = re.search(r'slide(\d+)\.xml', tgt)
                if m and txt:
                    starts.append((int(m.group(1)), txt))

        starts.sort(key=lambda x: x[0])
        hymns = []
        for idx, (start_slide_num, num_str) in enumerate(starts):
            end_slide_num = (starts[idx + 1][0] - 1) if (idx + 1 < len(starts)) else total_slides
            parsed_slides = []
            resolved_title = None
            for s_num in range(start_slide_num, end_slide_num + 1):
                s_name = f'ppt/slides/slide{s_num}.xml'
                if s_name not in names:
                    continue
                ps = parse_slide_from_xml(z.read(s_name), num_str)
                if not resolved_title and ps['title_found']:
                    resolved_title = ps['title_found']
                if ps['raw_text'].strip():
                    parsed_slides.append(ps)

            num_clean = num_str.strip()
            if resolved_title:
                m_t = TITLE_NUM_RE.match(resolved_title)
                if m_t:
                    title_clean = f"{num_clean} - {m_t.group(2).strip()}"
                else:
                    title_clean = resolved_title
            else:
                first_line = parsed_slides[0]['raw_text'].split('\n')[0].strip() if parsed_slides else f'Louvor {num_clean}'
                title_clean = f"{num_clean} - {first_line}"

            hymns.append({
                'uid': f'coletanea-2027:{num_clean}',
                'number': num_clean,
                'title': title_clean,
                'source': 'pptx-2027',
                'slides': parsed_slides
            })

        return hymns


def parse_legacy_json_song(song, col_slug, idx):
    title = str(song.get('title') or f'Louvor {idx + 1}').strip()
    m = re.match(r'^0*(\d{1,4})\s*[–—\-]\s*', title)
    num_str = m.group(1) if m else ''
    raw_content = str(song.get('content') or '')
    blocks = [b.strip() for b in re.split(r'\r?\n\r?\n+', raw_content) if b.strip()]
    slides = []
    for b in blocks:
        anns = []
        # Extrai blockquotes existentes para annotations estruturadas
        bq_re = re.compile(r'<blockquote\s+class="([^"]+)"[^>]*>([\s\S]*?)</blockquote>', re.I)
        plain_no_html = re.sub(r'<br\s*/?>', '\n', b, flags=re.I)
        plain_no_html = re.sub(r'<[^>]+>', '', plain_no_html)
        lines_plain = [ln.strip() for ln in plain_no_html.splitlines() if ln.strip()]

        # Estima intervalos de blockquote por linha quando existir
        cur_line = 0
        last_pos = 0
        for bm in bq_re.finditer(b):
            prefix = b[last_pos:bm.start()]
            prefix_plain = re.sub(r'<[^>]+>', '', re.sub(r'<br\s*/?>', '\n', prefix, flags=re.I))
            cur_line += len([x for x in prefix_plain.splitlines() if x.strip()])

            cls_str = bm.group(1).lower()
            inner_plain = re.sub(r'<[^>]+>', '', re.sub(r'<br\s*/?>', '\n', bm.group(2), flags=re.I))
            cnt_inner = max(1, len([x for x in inner_plain.splitlines() if x.strip()]))

            kind = 'bis'
            lbl = 'BIS'
            is_small = 'small' in cls_str
            rep_m = re.search(r'([2-6])x', cls_str)
            if rep_m:
                kind = f'{rep_m.group(1)}x'
                lbl = f'{rep_m.group(1)}X'
            elif 'bis' in cls_str:
                kind = 'bis'
                lbl = 'BIS'

            anns.append({
                'kind': kind,
                'label': lbl,
                'lineStart': cur_line,
                'lineEnd': cur_line + cnt_inner - 1,
                'small': is_small
            })
            cur_line += cnt_inner
            last_pos = bm.end()

        role = 'verse'
        slide_label = ''
        first_up = lines_plain[0].upper() if lines_plain else ''
        if first_up.startswith('CORO') or first_up.startswith('REFRÃO'):
            role = 'chorus'
            slide_label = 'CORO'
        elif first_up.startswith('FINAL'):
            role = 'final'
            slide_label = 'FINAL'

        slides.append({
            'role': role,
            'label': slide_label,
            'raw_text': '\n'.join(lines_plain),
            'html': b.replace('\n', '<br>'),
            'annotations': anns
        })

    return {
        'uid': f'{col_slug}:{idx}',
        'number': num_str,
        'title': title,
        'source': 'legacy-json',
        'slides': slides
    }


def create_schema(conn):
    cur = conn.cursor()
    cur.executescript("""
    PRAGMA foreign_keys = ON;

    DROP TABLE IF EXISTS hymn_slides;
    DROP TABLE IF EXISTS hymns;
    DROP TABLE IF EXISTS collection_assets;
    DROP TABLE IF EXISTS collections;
    DROP TABLE IF EXISTS app_meta;

    CREATE TABLE app_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );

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


def insert_collection(conn, slug, name, edition, is_primary, sort_order, hymns_list, media_list=None, warnings_list=None):
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    cur = conn.cursor()
    cur.execute(
        "INSERT INTO collections (slug, name, edition, is_primary, sort_order, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
        (slug, name, edition, 1 if is_primary else 0, sort_order, now)
    )
    col_id = cur.lastrowid

    for h_idx, h in enumerate(hymns_list):
        slides = h.get('slides') or []
        has_chorus = 1 if any(s.get('role') == 'chorus' for s in slides) else 0
        has_final = 1 if any(s.get('role') == 'final' for s in slides) else 0
        has_repeats = 1 if any(len(s.get('annotations') or []) > 0 for s in slides) else 0
        title = h['title']
        cur.execute(
            """INSERT INTO hymns (
                collection_id, uid, number, title, norm_title,
                slide_count, has_chorus, has_final, has_repeats,
                is_custom_edited, source, sort_order, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)""",
            (
                col_id, h['uid'], h.get('number') or '', title, normalize_search_text(title),
                len(slides), has_chorus, has_final, has_repeats,
                h.get('source') or 'system', h_idx, now
            )
        )
        hymn_id = cur.lastrowid
        for s_idx, s in enumerate(slides):
            cur.execute(
                """INSERT INTO hymn_slides (
                    hymn_id, slide_index, slide_role, slide_label,
                    raw_text, rendered_html, annotations_json, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    hymn_id, s_idx, s.get('role') or 'verse', s.get('label') or '',
                    s.get('raw_text') or '', s.get('html') or '',
                    json.dumps(s.get('annotations') or [], ensure_ascii=False), now
                )
            )

    for a_idx, m in enumerate(media_list or []):
        cur.execute(
            "INSERT INTO collection_assets (collection_id, asset_type, name, payload_json, sort_order, updated_at) VALUES (?, 'media', ?, ?, ?, ?)",
            (col_id, str(m.get('name') or 'Mídia'), json.dumps(m, ensure_ascii=False), a_idx, now)
        )
    for w_idx, w in enumerate(warnings_list or []):
        cur.execute(
            "INSERT INTO collection_assets (collection_id, asset_type, name, payload_json, sort_order, updated_at) VALUES (?, 'warning', ?, ?, ?, ?)",
            (col_id, str(w.get('name') or 'Aviso'), json.dumps(w, ensure_ascii=False), w_idx, now)
        )
    return col_id


def main():
    parser = argparse.ArgumentParser(description='Gera data/coletanea.db limpo exclusivamente a partir do PPTX 2027.')
    parser.add_argument('--pptx', default='Coletânea - Edição 2027 Projeção Oficial.pptx')
    parser.add_argument('--out', default=os.path.join('data', 'coletanea.db'))
    args = parser.parse_args()

    if not os.path.exists(args.pptx):
        print(f'ERRO: Arquivo PPTX não encontrado: {args.pptx}', file=sys.stderr)
        return 1

    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    tmp_db = args.out + '.tmp'
    if os.path.exists(tmp_db):
        os.remove(tmp_db)

    conn = sqlite3.connect(tmp_db)
    create_schema(conn)

    # Coletânea Principal — Edição 2027 (PPTX)
    hymns_2027 = parse_pptx_collection(args.pptx)
    primary_id = insert_collection(
        conn,
        slug='coletanea-2027',
        name='Coletânea Principal (2027)',
        edition='2027',
        is_primary=True,
        sort_order=0,
        hymns_list=hymns_2027
    )

    cur = conn.cursor()
    total_hymns = cur.execute("SELECT COUNT(*) FROM hymns").fetchone()[0]
    total_slides = cur.execute("SELECT COUNT(*) FROM hymn_slides").fetchone()[0]
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    meta_rows = [
        ('schema_version', '2'),
        ('cleaned_legacy_v3', '1'),
        ('primary_collection_id', str(primary_id)),
        ('primary_collection_slug', 'coletanea-2027'),
        ('edition', '2027'),
        ('total_hymns', str(total_hymns)),
        ('total_slides', str(total_slides)),
        ('updated_at', now),
    ]
    cur.executemany("INSERT INTO app_meta (key, value) VALUES (?, ?)", meta_rows)
    conn.commit()
    conn.execute("VACUUM")
    conn.close()

    if os.path.exists(args.out):
        os.remove(args.out)
    os.replace(tmp_db, args.out)
    print(f"OK: Banco SQLite gerado em {args.out} ({os.path.getsize(args.out):,} bytes)")
    print(f"    Coletânea Principal 2027: {len(hymns_2027)} louvores")
    print(f"    Total no banco: {total_hymns} louvores, {total_slides} slides")
    return 0


if __name__ == '__main__':
    sys.exit(main())
