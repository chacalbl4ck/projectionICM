#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""CLI/Helper JSON-over-stdio para server.js operar data/coletanea.db (SQLite 3)."""

import base64
import datetime
import json
import os
import re
import sqlite3
import sys
import tempfile
import unicodedata
import uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_hymn_db


def normalize_search(text):
    if not text:
        return ''
    s = unicodedata.normalize('NFD', str(text).lower())
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    s = s.replace('ç', 'c')
    s = re.sub(r'[.,/#!$%^&*;:{}=\-_`~()\[\]"\'?¿!¡]', ' ', s)
    return re.sub(r'\s+', ' ', s).strip()


def open_db(db_path):
    os.makedirs(os.path.dirname(os.path.abspath(db_path)), exist_ok=True)
    conn = sqlite3.connect(db_path, timeout=5.0)
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.executescript("""
    CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS collections (
        id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
        edition TEXT, is_primary INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS hymns (
        id INTEGER PRIMARY KEY AUTOINCREMENT, collection_id INTEGER NOT NULL, uid TEXT UNIQUE NOT NULL,
        number TEXT, title TEXT NOT NULL, norm_title TEXT NOT NULL, slide_count INTEGER NOT NULL DEFAULT 0,
        has_chorus INTEGER NOT NULL DEFAULT 0, has_final INTEGER NOT NULL DEFAULT 0, has_repeats INTEGER NOT NULL DEFAULT 0,
        is_custom_edited INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'system',
        sort_order INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
        FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS hymn_slides (
        id INTEGER PRIMARY KEY AUTOINCREMENT, hymn_id INTEGER NOT NULL, slide_index INTEGER NOT NULL,
        slide_role TEXT NOT NULL DEFAULT 'verse', slide_label TEXT, raw_text TEXT NOT NULL,
        rendered_html TEXT NOT NULL, annotations_json TEXT NOT NULL DEFAULT '[]', updated_at TEXT NOT NULL,
        FOREIGN KEY (hymn_id) REFERENCES hymns(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS collection_assets (
        id INTEGER PRIMARY KEY AUTOINCREMENT, collection_id INTEGER NOT NULL, asset_type TEXT NOT NULL,
        name TEXT NOT NULL, payload_json TEXT NOT NULL, sort_order INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
        FOREIGN KEY (collection_id) REFERENCES collections(id) ON DELETE CASCADE
    );
    """)
    return conn


def get_catalog(conn, include_slides=False):
    cur = conn.cursor()
    meta = dict(cur.execute("SELECT key, value FROM app_meta").fetchall())
    cols = []
    col_map = {}
    for cid, slug, name, edition, is_primary, sort_order in cur.execute(
        "SELECT id, slug, name, edition, is_primary, sort_order FROM collections ORDER BY is_primary DESC, sort_order ASC, id ASC"
    ):
        cobj = {
            'id': cid, 'slug': slug, 'name': name, 'edition': edition or '',
            'isPrimary': bool(is_primary), 'sortOrder': sort_order,
            'songs': [], 'media': [], 'warnings': []
        }
        cols.append(cobj)
        col_map[cid] = cobj

    hymn_map = {}
    for hid, cid, uid, number, title, scount, hch, hfin, hrep, hcust, src in cur.execute(
        "SELECT id, collection_id, uid, number, title, slide_count, has_chorus, has_final, has_repeats, is_custom_edited, source FROM hymns ORDER BY collection_id ASC, sort_order ASC, id ASC"
    ):
        if cid not in col_map:
            continue
        hobj = {
            'id': hid, 'collectionId': cid, 'uid': uid, 'number': number or '', 'title': title,
            'slideCount': scount, 'hasChorus': bool(hch), 'hasFinal': bool(hfin),
            'hasRepeats': bool(hrep), 'isCustomEdited': bool(hcust), 'source': src
        }
        if include_slides:
            hobj['slides'] = []
            hymn_map[hid] = hobj
        col_map[cid]['songs'].append(hobj)

    if include_slides:
        for hid, sidx, role, lbl, rtxt, rhtml, ajson in cur.execute(
            "SELECT hymn_id, slide_index, slide_role, slide_label, raw_text, rendered_html, annotations_json FROM hymn_slides ORDER BY hymn_id ASC, slide_index ASC"
        ):
            if hid not in hymn_map:
                continue
            try:
                anns = json.loads(ajson or '[]')
            except Exception:
                anns = []
            hymn_map[hid]['slides'].append({
                'slideIndex': sidx, 'role': role, 'label': lbl or '',
                'rawText': rtxt, 'renderedHtml': rhtml, 'annotations': anns
            })

    for cid, atype, pjson in cur.execute("SELECT collection_id, asset_type, payload_json FROM collection_assets ORDER BY sort_order ASC, id ASC"):
        if cid not in col_map:
            continue
        try:
            parsed = json.loads(pjson)
            if atype == 'warning':
                col_map[cid]['warnings'].append(parsed)
            else:
                col_map[cid]['media'].append(parsed)
        except Exception:
            pass

    return {'ok': True, 'schemaVersion': 1, 'edition': meta.get('edition', '2027'), 'meta': meta, 'collections': cols}


def get_hymn(conn, hymn_id=0, uid=''):
    cur = conn.cursor()
    if hymn_id and int(hymn_id) > 0:
        row = cur.execute(
            "SELECT id, collection_id, uid, number, title, slide_count, has_chorus, has_final, has_repeats, is_custom_edited, source FROM hymns WHERE id = ? LIMIT 1",
            (int(hymn_id),)
        ).fetchone()
    else:
        row = cur.execute(
            "SELECT id, collection_id, uid, number, title, slide_count, has_chorus, has_final, has_repeats, is_custom_edited, source FROM hymns WHERE uid = ? LIMIT 1",
            (uid or '',)
        ).fetchone()
    if not row:
        return None
    hid, cid, huid, num, title, scount, hch, hfin, hrep, hcust, src = row
    slides = []
    for sid, sidx, role, lbl, rtxt, rhtml, ajson in cur.execute(
        "SELECT id, slide_index, slide_role, slide_label, raw_text, rendered_html, annotations_json FROM hymn_slides WHERE hymn_id = ? ORDER BY slide_index ASC",
        (hid,)
    ):
        try:
            anns = json.loads(ajson or '[]')
        except Exception:
            anns = []
        slides.append({
            'id': sid, 'slideIndex': sidx, 'role': role, 'label': lbl or '',
            'rawText': rtxt, 'renderedHtml': rhtml, 'annotations': anns
        })
    return {
        'id': hid, 'collectionId': cid, 'uid': huid, 'number': num or '', 'title': title,
        'slideCount': scount, 'hasChorus': bool(hch), 'hasFinal': bool(hfin),
        'hasRepeats': bool(hrep), 'isCustomEdited': bool(hcust), 'source': src, 'slides': slides
    }


def save_hymn(conn, body):
    cur = conn.cursor()
    req_id = int(body.get('id') or 0)
    col_id = int(body.get('collectionId') or 0)
    title = str(body.get('title') or '').strip()
    if not title:
        raise ValueError('Título inválido.')
    num = str(body.get('number') or '').strip()
    if not num:
        m = re.match(r'^0*(\d{1,4})\s*[–—\-]\s*', title)
        if m:
            num = m.group(1)
    slides = body.get('slides') or []
    has_ch = 1 if any((s.get('role') == 'chorus') for s in slides) else 0
    has_fin = 1 if any((s.get('role') == 'final') for s in slides) else 0
    has_rep = 1 if any(len(s.get('annotations') or []) > 0 for s in slides) else 0
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    norm = normalize_search(title)

    if req_id > 0:
        cur.execute(
            "UPDATE hymns SET number=?, title=?, norm_title=?, slide_count=?, has_chorus=?, has_final=?, has_repeats=?, is_custom_edited=1, updated_at=? WHERE id=?",
            (num, title, norm, len(slides), has_ch, has_fin, has_rep, now, req_id)
        )
        saved_id = req_id
    else:
        if col_id <= 0:
            r = cur.execute("SELECT id FROM collections ORDER BY is_primary DESC, sort_order ASC LIMIT 1").fetchone()
            if r:
                col_id = r[0]
            else:
                cur.execute("INSERT INTO collections (slug, name, edition, is_primary, sort_order, updated_at) VALUES ('coletanea-principal', 'Coletânea Principal', '2027', 1, 0, ?)", (now,))
                col_id = cur.lastrowid
        next_ord = cur.execute("SELECT COALESCE(MAX(sort_order)+1, 0) FROM hymns WHERE collection_id=?", (col_id,)).fetchone()[0]
        uid = str(body.get('uid') or ('user:' + uuid.uuid4().hex))
        cur.execute(
            "INSERT INTO hymns (collection_id, uid, number, title, norm_title, slide_count, has_chorus, has_final, has_repeats, is_custom_edited, source, sort_order, updated_at) VALUES (?,?,?,?,?,?,?,?,?,1,?,?,?)",
            (col_id, uid, num, title, norm, len(slides), has_ch, has_fin, has_rep, str(body.get('source') or 'user'), next_ord, now)
        )
        saved_id = cur.lastrowid

    cur.execute("DELETE FROM hymn_slides WHERE hymn_id=?", (saved_id,))
    for idx, s in enumerate(slides):
        cur.execute(
            "INSERT INTO hymn_slides (hymn_id, slide_index, slide_role, slide_label, raw_text, rendered_html, annotations_json, updated_at) VALUES (?,?,?,?,?,?,?,?)",
            (saved_id, idx, str(s.get('role') or 'verse'), str(s.get('label') or ''), str(s.get('rawText') or ''), str(s.get('renderedHtml') or ''), json.dumps(s.get('annotations') or [], ensure_ascii=False), now)
        )
    conn.commit()
    return {'ok': True, 'hymn': get_hymn(conn, saved_id)}


def import_pptx_payload(conn, body):
    mode = str(body.get('mode') or 'update_primary')
    b64 = str(body.get('base64Data') or '')
    if not b64:
        raise ValueError('Arquivo PPTX vazio.')
    if ',' in b64[:128]:
        b64 = b64.split(',', 1)[1]
    raw_bytes = base64.b64decode(b64)
    preserve_custom = bool(body.get('preserveCustom', True))
    edition = str(body.get('edition') or '2027').strip() or '2027'
    file_name = str(body.get('fileName') or 'louvor.pptx')
    custom_title = str(body.get('customTitle') or '').strip()
    col_id = int(body.get('collectionId') or 0)

    fd, tmp_pptx = tempfile.mkstemp(suffix='.pptx')
    os.close(fd)
    try:
        with open(tmp_pptx, 'wb') as f:
            f.write(raw_bytes)

        cur = conn.cursor()
        now = datetime.datetime.now(datetime.timezone.utc).isoformat()

        if mode == 'add_hymn':
            # Importação de louvor único/separado a partir de um PPTX avulso
            import zipfile
            import xml.etree.ElementTree as ET
            with zipfile.ZipFile(tmp_pptx, 'r') as z:
                names = set(z.namelist())
                slide_files = sorted(
                    [n for n in names if n.startswith('ppt/slides/slide') and n.endswith('.xml')],
                    key=lambda s: int(s.split('slide')[-1].split('.')[0])
                )
                if not slide_files:
                    raise ValueError('O PPTX não contém slides.')

                parsed_slides = []
                detected_title = None
                for i_s, sf in enumerate(slide_files):
                    ps = build_hymn_db.parse_slide_from_xml(z.read(sf))
                    # Ignora slide 1 se for apenas um índice numérico (muitos números curtos)
                    if i_s == 0 and len(slide_files) > 1:
                        tokens = [ln.strip() for ln in (ps.get('raw_text') or '').splitlines() if ln.strip()]
                        num_only = sum(1 for tk in tokens if re.match(r'^\d{1,4}$', tk))
                        if len(tokens) > 20 and num_only >= len(tokens) * 0.7:
                            continue
                    if not detected_title and ps.get('title_found'):
                        detected_title = ps['title_found']
                    if (ps.get('raw_text') or '').strip():
                        parsed_slides.append(ps)

                if not parsed_slides:
                    raise ValueError('Nenhum slide com texto encontrado neste PPTX.')

                title = custom_title or detected_title or os.path.splitext(os.path.basename(file_name))[0]
                m_num = re.match(r'^0*(\d{1,4})\s*[–—\-]\s*(.+)$', title)
                num_str = m_num.group(1) if m_num else ''
                if m_num:
                    title = f"{num_str} - {m_num.group(2).strip()}"

                slides_payload = [{
                    'role': ps.get('role') or 'verse',
                    'label': ps.get('label') or '',
                    'rawText': ps.get('raw_text') or '',
                    'renderedHtml': ps.get('html') or '',
                    'annotations': ps.get('annotations') or []
                } for ps in parsed_slides]

                saved = save_hymn(conn, {
                    'collectionId': col_id,
                    'number': num_str,
                    'title': title,
                    'source': 'pptx-import',
                    'slides': slides_payload
                })
                return {'ok': True, 'mode': 'add_hymn', 'importedCount': 1, 'updatedCount': 0, 'skippedCustom': 0, 'hymn': saved['hymn']}

        # Modo 'update_primary': Atualiza a Coletânea Principal inteira a partir do PPTX
        hymns_parsed = build_hymn_db.parse_pptx_collection(tmp_pptx)
        if not hymns_parsed:
            raise ValueError('O PPTX não contém um índice de numeração no Slide 1 nem louvores reconhecidos.')

        row_pri = cur.execute("SELECT id, slug FROM collections WHERE is_primary = 1 ORDER BY sort_order ASC LIMIT 1").fetchone()
        if row_pri:
            target_col_id = row_pri[0]
            cur.execute("UPDATE collections SET name = ?, edition = ?, updated_at = ? WHERE id = ?",
                        (f'Coletânea Principal ({edition})', edition, now, target_col_id))
        else:
            cur.execute("INSERT INTO collections (slug, name, edition, is_primary, sort_order, updated_at) VALUES ('coletanea-principal', ?, ?, 1, 0, ?)",
                        (f'Coletânea Principal ({edition})', edition, now))
            target_col_id = cur.lastrowid

        updated_cnt = 0
        inserted_cnt = 0
        skipped_custom = 0
        for idx, h in enumerate(hymns_parsed):
            uid = h['uid']
            existing = cur.execute("SELECT id, is_custom_edited FROM hymns WHERE uid = ? LIMIT 1", (uid,)).fetchone()
            if existing and preserve_custom and existing[1] == 1:
                skipped_custom += 1
                continue

            slides = h.get('slides') or []
            has_ch = 1 if any(s.get('role') == 'chorus' for s in slides) else 0
            has_fin = 1 if any(s.get('role') == 'final' for s in slides) else 0
            has_rep = 1 if any(len(s.get('annotations') or []) > 0 for s in slides) else 0
            title = h['title']
            num = h.get('number') or ''
            norm = normalize_search(title)

            if existing:
                hid = existing[0]
                cur.execute(
                    "UPDATE hymns SET collection_id=?, number=?, title=?, norm_title=?, slide_count=?, has_chorus=?, has_final=?, has_repeats=?, is_custom_edited=0, source='pptx-update', sort_order=?, updated_at=? WHERE id=?",
                    (target_col_id, num, title, norm, len(slides), has_ch, has_fin, has_rep, idx, now, hid)
                )
                cur.execute("DELETE FROM hymn_slides WHERE hymn_id=?", (hid,))
                updated_cnt += 1
            else:
                cur.execute(
                    "INSERT INTO hymns (collection_id, uid, number, title, norm_title, slide_count, has_chorus, has_final, has_repeats, is_custom_edited, source, sort_order, updated_at) VALUES (?,?,?,?,?,?,?,?,?,0,'pptx-update',?,?)",
                    (target_col_id, uid, num, title, norm, len(slides), has_ch, has_fin, has_rep, idx, now)
                )
                hid = cur.lastrowid
                inserted_cnt += 1

            for s_idx, s in enumerate(slides):
                cur.execute(
                    "INSERT INTO hymn_slides (hymn_id, slide_index, slide_role, slide_label, raw_text, rendered_html, annotations_json, updated_at) VALUES (?,?,?,?,?,?,?,?)",
                    (hid, s_idx, s.get('role') or 'verse', s.get('label') or '', s.get('raw_text') or '', s.get('html') or '', json.dumps(s.get('annotations') or [], ensure_ascii=False), now)
                )

        cur.execute("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('edition', ?)", (edition,))
        cur.execute("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('updated_at', ?)", (now,))
        conn.commit()
        return {
            'ok': True, 'mode': 'update_primary',
            'importedCount': inserted_cnt, 'updatedCount': updated_cnt, 'skippedCustom': skipped_custom,
            'totalProcessed': len(hymns_parsed)
        }
    finally:
        try:
            os.remove(tmp_pptx)
        except Exception:
            pass


def main():
    if len(sys.argv) < 3:
        return 1
    cmd = sys.argv[1]
    db_path = sys.argv[2]
    payload = {}
    if cmd not in ('catalog', 'dump') and not sys.stdin.isatty():
        raw = sys.stdin.read().strip()
        if raw:
            payload = json.loads(raw)

    conn = open_db(db_path)
    try:
        if cmd == 'catalog':
            res = get_catalog(conn, False)
        elif cmd == 'dump':
            res = get_catalog(conn, True)
        elif cmd == 'get_hymn':
            h = get_hymn(conn, payload.get('id', 0), payload.get('uid', ''))
            res = {'ok': True, 'hymn': h} if h else {'ok': False, 'error': 'Louvor não encontrado.'}
        elif cmd == 'save_hymn':
            res = save_hymn(conn, payload)
        elif cmd == 'delete_hymn':
            conn.execute("DELETE FROM hymns WHERE id=?", (int(payload.get('id') or 0),))
            conn.commit()
            res = {'ok': True}
        elif cmd == 'create_collection':
            name = str(payload.get('name') or '').strip()
            now = datetime.datetime.now(datetime.timezone.utc).isoformat()
            ordv = conn.execute("SELECT COALESCE(MAX(sort_order)+1, 1) FROM collections").fetchone()[0]
            slug = (re.sub(r'[^a-z0-9]+', '-', normalize_search(name)).strip('-') or 'pasta') + f'-{ordv}'
            cur = conn.cursor()
            cur.execute("INSERT INTO collections (slug, name, edition, is_primary, sort_order, updated_at) VALUES (?,?,?,0,?,?)", (slug, name, 'user', ordv, now))
            conn.commit()
            res = {'ok': True, 'collection': {'id': cur.lastrowid, 'slug': slug, 'name': name, 'edition': 'user', 'isPrimary': False, 'sortOrder': ordv}}
        elif cmd == 'save_assets':
            cid = int(payload.get('collectionId') or 0)
            now = datetime.datetime.now(datetime.timezone.utc).isoformat()
            conn.execute("DELETE FROM collection_assets WHERE collection_id=?", (cid,))
            for i, m in enumerate(payload.get('media') or []):
                conn.execute("INSERT INTO collection_assets (collection_id, asset_type, name, payload_json, sort_order, updated_at) VALUES (?,'media',?,?,?,?)", (cid, str(m.get('name') or 'Mídia'), json.dumps(m, ensure_ascii=False), i, now))
            for i, w in enumerate(payload.get('warnings') or []):
                conn.execute("INSERT INTO collection_assets (collection_id, asset_type, name, payload_json, sort_order, updated_at) VALUES (?,'warning',?,?,?,?)", (cid, str(w.get('name') or 'Aviso'), json.dumps(w, ensure_ascii=False), i, now))
            conn.commit()
            res = {'ok': True}
        elif cmd == 'import_pptx':
            res = import_pptx_payload(conn, payload)
        else:
            res = {'ok': False, 'error': 'Comando inválido.'}
        sys.stdout.write(json.dumps(res, ensure_ascii=False))
        return 0
    finally:
        conn.close()


if __name__ == '__main__':
    sys.exit(main())
