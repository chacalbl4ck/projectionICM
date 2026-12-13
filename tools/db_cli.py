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


USER_DB_MAX_BYTES = 80 * 1024 * 1024


def _parse_suffix_int(filename, prefix):
    stem = os.path.splitext(os.path.basename(filename))[0]
    if not stem.lower().startswith(prefix.lower()):
        return 0
    try:
        return int(stem[len(prefix):])
    except Exception:
        return 0


def resolve_cias_db_paths(primary_db_path):
    base_dir = os.path.dirname(os.path.abspath(primary_db_path))
    if not os.path.isdir(base_dir):
        return []
    parts = [
        os.path.join(base_dir, f) for f in os.listdir(base_dir)
        if f.lower().startswith('cias_part') and f.lower().endswith('.db') and os.path.isfile(os.path.join(base_dir, f))
    ]
    parts.sort(key=lambda p: (_parse_suffix_int(p, 'cias_part'), p.lower()))
    mono = os.path.join(base_dir, 'cias.db')
    if os.path.isfile(mono):
        parts.append(mono)
    sem_anim = os.path.join(base_dir, 'cias_sem_animacao.db')
    if os.path.isfile(sem_anim):
        parts.append(sem_anim)
    return parts


def resolve_user_db_paths(primary_db_path):
    base_dir = os.path.dirname(os.path.abspath(primary_db_path))
    if not os.path.isdir(base_dir):
        return []
    items = []
    for f in os.listdir(base_dir):
        if f.lower().startswith('user_') and f.lower().endswith('.db'):
            idx = _parse_suffix_int(f, 'user_')
            fp = os.path.join(base_dir, f)
            if idx > 0 and os.path.isfile(fp):
                items.append((idx, fp))
    items.sort(key=lambda x: x[0])
    return items


def open_writable_user_shard(primary_db_path, max_bytes=USER_DB_MAX_BYTES):
    base_dir = os.path.dirname(os.path.abspath(primary_db_path))
    existing = resolve_user_db_paths(primary_db_path)
    if not existing:
        idx = 1
        path = os.path.join(base_dir, 'user_1.db')
    else:
        latest_idx, latest_path = existing[-1]
        if os.path.getsize(latest_path) >= max_bytes:
            idx = latest_idx + 1
            path = os.path.join(base_dir, f'user_{idx}.db')
        else:
            idx = latest_idx
            path = latest_path
    return open_db(path), idx, path


def find_owner_db_path(primary_db_path, hymn_id=0, uid=''):
    hid = int(hymn_id or 0)
    u = str(uid or '')
    user_paths = [p for _, p in resolve_user_db_paths(primary_db_path)]
    cias_paths = resolve_cias_db_paths(primary_db_path)
    if hid >= 200000 or u.lower().startswith('user:'):
        candidates = user_paths + [primary_db_path] + cias_paths
    elif hid >= 100000 or u.lower().startswith('cia-'):
        candidates = cias_paths + user_paths + [primary_db_path]
    else:
        candidates = [primary_db_path] + user_paths + cias_paths

    for p in candidates:
        if not p or not os.path.isfile(p):
            continue
        c = None
        try:
            c = sqlite3.connect(f'file:{p}?mode=ro', uri=True, timeout=3.0)
            row = c.execute(
                "SELECT 1 FROM hymns WHERE id = ? LIMIT 1" if hid > 0 else "SELECT 1 FROM hymns WHERE uid = ? LIMIT 1",
                (hid if hid > 0 else u,)
            ).fetchone()
            if row:
                return p
        except Exception:
            pass
        finally:
            if c:
                c.close()
    return None


def get_catalog(conn, include_slides=False, primary_db_path=None):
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

    if primary_db_path:
        extra_paths = resolve_cias_db_paths(primary_db_path) + [p for _, p in resolve_user_db_paths(primary_db_path)]
        for extra_p in extra_paths:
            cconn = None
            try:
                cconn = sqlite3.connect(f'file:{extra_p}?mode=ro', uri=True, timeout=3.0)
                sub_cat = get_catalog(cconn, include_slides=include_slides, primary_db_path=None)
                for col in sub_cat.get('collections') or []:
                    cid = col.get('id')
                    if cid not in col_map:
                        cols.append(col)
                        col_map[cid] = col
                    else:
                        col_map[cid]['songs'].extend(col.get('songs') or [])
                        col_map[cid]['media'].extend(col.get('media') or [])
                        col_map[cid]['warnings'].extend(col.get('warnings') or [])
            except Exception:
                pass
            finally:
                if cconn:
                    cconn.close()

    return {'ok': True, 'schemaVersion': 1, 'edition': meta.get('edition', '2027'), 'meta': meta, 'collections': cols}


def get_media_asset(cias_db_paths, asset_hash):
    clean = str(asset_hash or '').strip().lower()
    if not cias_db_paths or not re.match(r'^[a-f0-9]{16,64}$', clean):
        return {'ok': False, 'error': 'Hash inválido.'}
    for cias_db_path in cias_db_paths:
        cconn = None
        try:
            cconn = sqlite3.connect(f'file:{cias_db_path}?mode=ro', uri=True, timeout=3.0)
            row = cconn.execute("SELECT mime_type, data FROM media_assets WHERE hash = ? LIMIT 1", (clean,)).fetchone()
            if row and row[1]:
                return {
                    'ok': True,
                    'mime': row[0] or 'application/octet-stream',
                    'data': base64.b64encode(bytes(row[1])).decode('ascii')
                }
        except Exception:
            pass
        finally:
            if cconn:
                cconn.close()
    return {'ok': False, 'error': 'Mídia não encontrada.'}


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


def save_hymn(conn, body, primary_db_path=None):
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

    target_conn = conn
    close_target = False
    shard_idx = 1
    if req_id <= 0 and primary_db_path:
        target_conn, shard_idx, _ = open_writable_user_shard(primary_db_path)
        close_target = True

    try:
        cur = target_conn.cursor()
        if req_id > 0:
            cur.execute(
                "UPDATE hymns SET number=?, title=?, norm_title=?, slide_count=?, has_chorus=?, has_final=?, has_repeats=?, is_custom_edited=1, updated_at=? WHERE id=?",
                (num, title, norm, len(slides), has_ch, has_fin, has_rep, now, req_id)
            )
            saved_id = req_id
        else:
            if col_id <= 0:
                col_id = 2001
            if not cur.execute("SELECT 1 FROM collections WHERE id=? LIMIT 1", (col_id,)).fetchone():
                c_slug = 'coletanea-2027' if col_id == 1 else ('coletanea-cias-animada' if col_id == 1001 else f'louvores-usuario-{col_id}')
                c_name = 'Coletânea Principal (2027)' if col_id == 1 else ('Coletânea CIAs (Animada)' if col_id == 1001 else 'Louvores Adicionados')
                c_ed = '2027' if col_id == 1 else ('cias-2027' if col_id == 1001 else 'user')
                c_pri = 1 if col_id == 1 else 0
                c_ord = 0 if col_id == 1 else (1 if col_id == 1001 else 20)
                cur.execute(
                    "INSERT OR IGNORE INTO collections (id, slug, name, edition, is_primary, sort_order, updated_at) VALUES (?,?,?,?,?,?,?)",
                    (col_id, c_slug, c_name, c_ed, c_pri, c_ord, now)
                )
            next_ord = cur.execute("SELECT COALESCE(MAX(sort_order)+1, 0) FROM hymns WHERE collection_id=?", (col_id,)).fetchone()[0]
            uid = str(body.get('uid') or ('user:' + uuid.uuid4().hex))
            if close_target:
                min_base = 200000 + (max(1, shard_idx) - 1) * 100000
                cur_max = cur.execute("SELECT COALESCE(MAX(id), ?) FROM hymns", (min_base,)).fetchone()[0]
                assigned_id = max(min_base, int(cur_max)) + 1
                cur.execute(
                    "INSERT INTO hymns (id, collection_id, uid, number, title, norm_title, slide_count, has_chorus, has_final, has_repeats, is_custom_edited, source, sort_order, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?,?)",
                    (assigned_id, col_id, uid, num, title, norm, len(slides), has_ch, has_fin, has_rep, str(body.get('source') or 'user'), next_ord, now)
                )
                saved_id = assigned_id
            else:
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
        target_conn.commit()
        return {'ok': True, 'hymn': get_hymn(target_conn, saved_id)}
    finally:
        if close_target:
            target_conn.close()


def import_pptx_payload(conn, body, primary_db_path=None):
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
                }, primary_db_path=primary_db_path)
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
            res = get_catalog(conn, False, db_path)
        elif cmd == 'dump':
            res = get_catalog(conn, True, db_path)
        elif cmd == 'asset':
            res = get_media_asset(resolve_cias_db_paths(db_path), payload.get('hash', ''))
        elif cmd == 'get_hymn':
            hid = int(payload.get('id', 0) or 0)
            uid = str(payload.get('uid', '') or '')
            owner = find_owner_db_path(db_path, hid, uid)
            h = None
            if owner:
                oc = sqlite3.connect(f'file:{owner}?mode=ro', uri=True, timeout=3.0)
                try:
                    h = get_hymn(oc, hid, uid)
                finally:
                    oc.close()
            res = {'ok': True, 'hymn': h} if h else {'ok': False, 'error': 'Louvor não encontrado.'}
        elif cmd == 'save_hymn':
            hid = int(payload.get('id', 0) or 0)
            uid = str(payload.get('uid', '') or '')
            if hid > 0:
                owner = find_owner_db_path(db_path, hid, uid)
                if owner and os.path.abspath(owner) != os.path.abspath(db_path):
                    oc = sqlite3.connect(owner, timeout=5.0)
                    try:
                        res = save_hymn(oc, payload, primary_db_path=None)
                    finally:
                        oc.close()
                else:
                    res = save_hymn(conn, payload, primary_db_path=None)
            else:
                res = save_hymn(conn, payload, primary_db_path=db_path)
        elif cmd == 'delete_hymn':
            hid = int(payload.get('id') or 0)
            owner = find_owner_db_path(db_path, hid, '')
            if owner and os.path.abspath(owner) != os.path.abspath(db_path):
                oc = sqlite3.connect(owner, timeout=5.0)
                try:
                    oc.execute("DELETE FROM hymns WHERE id=?", (hid,))
                    oc.commit()
                finally:
                    oc.close()
            else:
                conn.execute("DELETE FROM hymns WHERE id=?", (hid,))
                conn.commit()
            res = {'ok': True}
        elif cmd == 'create_collection':
            name = str(payload.get('name') or '').strip()
            now = datetime.datetime.now(datetime.timezone.utc).isoformat()
            uconn, _, _ = open_writable_user_shard(db_path)
            try:
                max_id, ordv = uconn.execute("SELECT COALESCE(MAX(id), 2000), COALESCE(MAX(sort_order)+1, 10) FROM collections").fetchone()
                new_cid = max(2000, int(max_id)) + 1
                slug = (re.sub(r'[^a-z0-9]+', '-', normalize_search(name)).strip('-') or 'pasta') + f'-{new_cid}'
                uconn.execute("INSERT INTO collections (id, slug, name, edition, is_primary, sort_order, updated_at) VALUES (?,?,?,?,0,?,?)", (new_cid, slug, name, 'user', ordv, now))
                uconn.commit()
                res = {'ok': True, 'collection': {'id': new_cid, 'slug': slug, 'name': name, 'edition': 'user', 'isPrimary': False, 'sortOrder': ordv}}
            finally:
                uconn.close()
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
            res = import_pptx_payload(conn, payload, primary_db_path=db_path)
        else:
            res = {'ok': False, 'error': 'Comando inválido.'}
        sys.stdout.write(json.dumps(res, ensure_ascii=False))
        return 0
    finally:
        conn.close()


if __name__ == '__main__':
    sys.exit(main())
