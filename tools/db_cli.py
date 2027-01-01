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
    CREATE TABLE IF NOT EXISTS media_assets (
        hash TEXT PRIMARY KEY, mime_type TEXT NOT NULL, ext TEXT NOT NULL, data BLOB NOT NULL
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


def save_media_assets_to_owner(primary_db_path, hymn_id, assets_dict):
    if not assets_dict:
        return
    owner = find_owner_db_path(primary_db_path, hymn_id=hymn_id) if hymn_id else primary_db_path
    if not owner:
        owner = primary_db_path
    c = open_db(owner)
    try:
        for ah, (o_ext, mime, blob) in assets_dict.items():
            if not blob:
                continue
            c.execute(
                "INSERT OR REPLACE INTO media_assets (hash, mime_type, ext, data) VALUES (?, ?, ?, ?)",
                (ah, mime or 'application/octet-stream', o_ext or '.png', sqlite3.Binary(blob))
            )
        c.commit()
    finally:
        c.close()


def _read_index_hyperlinks(z, max_index_slide, min_target_slide):
    import xml.etree.ElementTree as ET
    ns = build_hymn_db.NS
    r_id_attr = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'
    names = set(z.namelist())
    by_target = {}
    for sn in range(1, max_index_slide + 1):
        sp = f'ppt/slides/slide{sn}.xml'
        rp = f'ppt/slides/_rels/slide{sn}.xml.rels'
        if sp not in names or rp not in names:
            continue
        rmap = {rel.attrib['Id']: rel.attrib.get('Target', '') for rel in ET.fromstring(z.read(rp))}
        root = ET.fromstring(z.read(sp))
        for p in root.findall('.//a:p', ns):
            target_num = 0
            for hl in p.findall('.//a:hlinkClick', ns):
                rid = hl.attrib.get(r_id_attr, '')
                m = re.search(r'slide(\d+)\.xml', rmap.get(rid, ''))
                if m:
                    tn = int(m.group(1))
                    if tn >= min_target_slide:
                        target_num = tn
                        break
            if target_num < min_target_slide or target_num in by_target:
                continue
            full_text = re.sub(r'\s+', ' ', ''.join(t.text or '' for t in p.findall('.//a:t', ns))).strip()
            if full_text:
                by_target[target_num] = (target_num, full_text)
    return sorted(by_target.values(), key=lambda x: x[0])


def import_pptx_payload(conn, body, primary_db_path=None):
    import shutil
    import zipfile
    import xml.etree.ElementTree as ET

    mode = str(body.get('mode') or 'update_primary')
    preserve_custom = bool(body.get('preserveCustom', True))
    edition = str(body.get('edition') or '2027').strip() or '2027'
    file_name = str(body.get('fileName') or 'louvor.pptx')
    custom_title = str(body.get('customTitle') or '').strip()
    col_id = int(body.get('collectionId') or 0)
    raw_start = int(body.get('startSlide') or 0)
    content_start_slide = raw_start if raw_start >= 1 else (1 if mode == 'add_hymn' else 2)
    keep_animations = bool(body.get('keepAnimations', False))

    ext_temp_path = str(body.get('pptxTempPath') or '').strip()
    created_tmp = False
    if ext_temp_path and os.path.isfile(ext_temp_path):
        tmp_pptx = ext_temp_path
    else:
        b64 = str(body.get('base64Data') or '')
        if not b64:
            raise ValueError('Arquivo PPTX vazio.')
        if ',' in b64[:128]:
            b64 = b64.split(',', 1)[1]
        raw_bytes = base64.b64decode(b64)
        fd, tmp_pptx = tempfile.mkstemp(suffix='.pptx')
        os.close(fd)
        created_tmp = True
        with open(tmp_pptx, 'wb') as f:
            f.write(raw_bytes)

    rich_work_dir = None
    rich_assets = {}
    try:
        cur = conn.cursor()
        now = datetime.datetime.now(datetime.timezone.utc).isoformat()

        build_cias_mod = None
        if keep_animations:
            import build_cias_db as build_cias_mod  # noqa: E402
            rich_work_dir = tempfile.mkdtemp(prefix='icm_pptx_rich_')

        def _parse_any_slide(z, slide_path, sw, sh, theme_cache, reg_fn):
            if keep_animations and build_cias_mod is not None:
                ps_r = build_cias_mod.parse_rich_slide(z, slide_path, sw, sh, theme_cache, reg_fn)
                raw_txt = ps_r.get('raw_text') or ''
                rhtml = ps_r.get('rendered_html') or ''
                m_t = re.search(r'(?m)^0*(\d{1,4})\s*[–—\-]\s*([^\n]{2,80})$', raw_txt)
                t_found = m_t.group(0).strip() if m_t else None
                return {
                    'role': 'rich', 'label': 'CIA Animado', 'raw_text': raw_txt,
                    'html': rhtml, 'annotations': [], 'title_found': t_found,
                    'has_visual': ('<img ' in rhtml)
                }
            ps_p = build_hymn_db.parse_slide_from_xml(z.read(slide_path))
            ps_p['has_visual'] = False
            return ps_p

        def _prepare_rich_zip(z):
            prs = ET.fromstring(z.read('ppt/presentation.xml'))
            sld_sz = prs.find('.//p:sldSz', build_hymn_db.NS)
            sw = float(sld_sz.attrib.get('cx', 12192000)) if sld_sz is not None else 12192000.0
            sh = float(sld_sz.attrib.get('cy', 6858000)) if sld_sz is not None else 6858000.0
            media_reg = {}
            theme_cache = {}
            mime_map = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml'}

            def reg_media(zip_path):
                import hashlib
                if zip_path not in z.namelist():
                    return None
                raw_b = z.read(zip_path)
                ext = os.path.splitext(zip_path)[1].lower() or '.png'
                if keep_animations and build_cias_mod is not None and os.name == 'nt' and ext in ('.emf', '.wmf', '.wdp'):
                    # Registra para conversão via imgopt quando necessário
                    h_sha = hashlib.sha1(raw_b).hexdigest()
                    if h_sha not in media_reg:
                        rp = os.path.join(rich_work_dir, h_sha + ext)
                        with open(rp, 'wb') as rf:
                            rf.write(raw_b)
                        media_reg[h_sha] = {'raw_path': rp, 'ext': ext}
                    return h_sha
                h_sha = hashlib.sha1(raw_b).hexdigest()
                if h_sha not in rich_assets:
                    norm_ext = '.jpg' if ext == '.jpeg' else ext
                    rich_assets[h_sha] = (norm_ext, mime_map.get(ext, 'application/octet-stream'), raw_b)
                return h_sha

            return sw, sh, theme_cache, reg_media, media_reg

        def _finalize_pending_media(media_reg):
            if not media_reg or not rich_work_dir or build_cias_mod is None:
                return
            try:
                import subprocess
                imgopt_exe = build_cias_mod.compile_imgopt(rich_work_dir)
                man = os.path.join(rich_work_dir, 'man.txt')
                opt = os.path.join(rich_work_dir, 'opt')
                os.makedirs(opt, exist_ok=True)
                with open(man, 'w', encoding='utf-8') as mf:
                    for h_sha, info in media_reg.items():
                        mf.write(f"{h_sha}\t{info['raw_path']}\t{info['ext']}\n")
                subprocess.run([imgopt_exe, man, opt], capture_output=True, text=True, check=True)
                mime_map = {'.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif'}
                for h_sha in media_reg:
                    mp = os.path.join(opt, h_sha + '.meta')
                    if not os.path.isfile(mp):
                        continue
                    mt = open(mp, encoding='utf-8').read().strip()
                    if mt.startswith('ERR\t'):
                        continue
                    o_ext, _ = mt.split('\t', 1)
                    ap = os.path.join(opt, h_sha + o_ext)
                    if os.path.isfile(ap):
                        rich_assets[h_sha] = (o_ext, mime_map.get(o_ext, 'application/octet-stream'), open(ap, 'rb').read())
            except Exception:
                pass

        with zipfile.ZipFile(tmp_pptx, 'r') as z:
            names = set(z.namelist())
            slide_nums = sorted([
                int(n.split('slide')[-1].split('.')[0])
                for n in names if n.startswith('ppt/slides/slide') and n.endswith('.xml')
            ])
            if not slide_nums:
                raise ValueError('O PPTX não contém slides.')
            sw, sh, theme_cache, reg_media, media_reg = _prepare_rich_zip(z)

            if mode == 'add_hymn':
                parsed_slides = []
                detected_title = None
                for i_s, sn in enumerate(slide_nums):
                    if sn < content_start_slide:
                        continue
                    sf = f'ppt/slides/slide{sn}.xml'
                    ps = _parse_any_slide(z, sf, sw, sh, theme_cache, reg_media)
                    if i_s == 0 and content_start_slide == 1 and len(slide_nums) > 1:
                        tokens = [ln.strip() for ln in (ps.get('raw_text') or '').splitlines() if ln.strip()]
                        num_only = sum(1 for tk in tokens if re.match(r'^\d{1,4}$', tk))
                        if len(tokens) > 20 and num_only >= len(tokens) * 0.7:
                            continue
                    if not detected_title and ps.get('title_found'):
                        detected_title = ps['title_found']
                    if (ps.get('raw_text') or '').strip() or ps.get('has_visual'):
                        parsed_slides.append(ps)

                if not parsed_slides:
                    raise ValueError(f'Nenhum slide válido encontrado a partir do slide {content_start_slide}.')

                _finalize_pending_media(media_reg)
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
                    'source': 'pptx-import-rich' if keep_animations else 'pptx-import',
                    'slides': slides_payload
                }, primary_db_path=primary_db_path)
                if rich_assets and primary_db_path and saved and saved.get('hymn'):
                    save_media_assets_to_owner(primary_db_path, saved['hymn']['id'], rich_assets)
                return {'ok': True, 'mode': 'add_hymn', 'importedCount': 1, 'updatedCount': 0, 'skippedCustom': 0, 'hymn': saved['hymn']}

            # Modo compilação (update_primary ou add_compilation)
            max_idx_slide = max(1, content_start_slide - 1)
            starts = _read_index_hyperlinks(z, max_idx_slide, content_start_slide)
            hymns_parsed = []
            last_sn = slide_nums[-1]

            if starts:
                for idx, (s_from, idx_lbl) in enumerate(starts):
                    s_to = (starts[idx + 1][0] - 1) if (idx + 1 < len(starts)) else last_sn
                    h_slides = []
                    found_title = None
                    for sn in range(s_from, s_to + 1):
                        sp = f'ppt/slides/slide{sn}.xml'
                        if sp not in names:
                            continue
                        ps = _parse_any_slide(z, sp, sw, sh, theme_cache, reg_media)
                        if not found_title and ps.get('title_found'):
                            found_title = ps['title_found']
                        if (ps.get('raw_text') or '').strip() or ps.get('has_visual'):
                            h_slides.append(ps)
                    if not h_slides:
                        continue
                    m_trail = re.match(r'^(.+?)\.{2,}\s*0*(\d{1,4})\s*$', idx_lbl.strip())
                    has_explicit_num = bool(re.match(r'^\d{1,4}$', idx_lbl.strip()) or m_trail)
                    num_clean = (m_trail.group(2) if m_trail else idx_lbl.strip()) if has_explicit_num else ''
                    if found_title:
                        m_t = re.match(r'^0*(\d{1,4})\s*[–—\-]\s*(.+)$', found_title)
                        title_clean = f"{num_clean} - {m_t.group(2).strip()}" if (m_t and has_explicit_num) else found_title
                    elif m_trail:
                        title_clean = f"{num_clean} - {m_trail.group(1).strip()}"
                    elif not re.match(r'^\d{1,4}$', idx_lbl.strip()):
                        title_clean = idx_lbl.strip()
                    else:
                        fl = (h_slides[0].get('raw_text') or '').split('\n')[0].strip()
                        title_clean = f"{num_clean} - {fl or ('Louvor ' + num_clean)}"
                    uid_key = num_clean or str(idx + 1)
                    uid_pref = f"user-pptx:{uuid.uuid4().hex[:8]}:{uid_key}" if mode == 'add_compilation' else f"coletanea-2027:{uid_key}"
                    hymns_parsed.append({'uid': uid_pref, 'number': num_clean, 'title': title_clean, 'slides': h_slides})
            else:
                cur_h = None
                for sn in slide_nums:
                    if sn < content_start_slide:
                        continue
                    sp = f'ppt/slides/slide{sn}.xml'
                    ps = _parse_any_slide(z, sp, sw, sh, theme_cache, reg_media)
                    if ps.get('title_found') or cur_h is None:
                        if cur_h and cur_h['slides']:
                            hymns_parsed.append(cur_h)
                        raw_t = ps.get('title_found') or f"Louvor {len(hymns_parsed) + 1}"
                        m_t = re.match(r'^0*(\d{1,4})\s*[–—\-]\s*(.+)$', raw_t)
                        n_str = m_t.group(1) if m_t else str(len(hymns_parsed) + 1)
                        t_clean = f"{n_str} - {m_t.group(2).strip()}" if m_t else raw_t
                        uid_pref = f"user-pptx:{uuid.uuid4().hex[:8]}:{n_str}" if mode == 'add_compilation' else f"coletanea-2027:{n_str}"
                        cur_h = {'uid': uid_pref, 'number': n_str, 'title': t_clean, 'slides': []}
                    if (ps.get('raw_text') or '').strip() or ps.get('has_visual'):
                        cur_h['slides'].append(ps)
                if cur_h and cur_h['slides']:
                    hymns_parsed.append(cur_h)

            if not hymns_parsed:
                raise ValueError(f'Nenhum louvor reconhecido a partir do slide {content_start_slide}.')

            _finalize_pending_media(media_reg)

            if mode == 'add_compilation':
                imp_cnt = 0
                for h_item in hymns_parsed:
                    slides_payload = [{
                        'role': s.get('role') or 'verse',
                        'label': s.get('label') or '',
                        'rawText': s.get('raw_text') or '',
                        'renderedHtml': s.get('html') or '',
                        'annotations': s.get('annotations') or []
                    } for s in h_item['slides']]
                    saved = save_hymn(conn, {
                        'collectionId': col_id,
                        'uid': h_item['uid'],
                        'number': h_item['number'],
                        'title': h_item['title'],
                        'source': 'pptx-compilation-rich' if keep_animations else 'pptx-compilation',
                        'slides': slides_payload
                    }, primary_db_path=primary_db_path)
                    if rich_assets and saved and saved.get('hymn'):
                        save_media_assets_to_owner(primary_db_path, saved['hymn']['id'], rich_assets)
                    imp_cnt += 1
                return {'ok': True, 'mode': 'add_compilation', 'collectionId': col_id, 'importedCount': imp_cnt, 'updatedCount': 0, 'skippedCustom': 0}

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
        if rich_assets:
            save_media_assets_to_owner(primary_db_path, 0, rich_assets)
        return {
            'ok': True, 'mode': 'update_primary',
            'importedCount': inserted_cnt, 'updatedCount': updated_cnt, 'skippedCustom': skipped_custom,
            'totalProcessed': len(hymns_parsed)
        }
    finally:
        if created_tmp:
            try:
                os.remove(tmp_pptx)
            except Exception:
                pass
        if rich_work_dir:
            shutil.rmtree(rich_work_dir, ignore_errors=True)


def _hymn_fingerprint(title, number, slides):
    import hashlib
    parts = [str(number or ''), str(title or ''), str(len(slides))]
    for s in slides:
        parts.append(
            f"{s[0]}:{s[1] or ''}:{s[2] or ''}:{s[3] or ''}:{s[5] or '[]'}:{s[4] or ''}"
        )
    return hashlib.sha256('\n'.join(parts).encode('utf-8')).hexdigest()


def merge_incoming_database_incremental(live_db_path, incoming_db_path, remove_deleted=True):
    if not os.path.isfile(incoming_db_path):
        return {'ok': False, 'error': 'Arquivo .db de entrada não encontrado.'}
    if not os.path.isfile(live_db_path):
        os.makedirs(os.path.dirname(os.path.abspath(live_db_path)), exist_ok=True)
        shutil.copy2(incoming_db_path, live_db_path)
        rc = sqlite3.connect(live_db_path, timeout=5.0)
        try:
            cnt = rc.execute("SELECT COUNT(*) FROM hymns").fetchone()[0]
        finally:
            rc.close()
        return {'ok': True, 'targetFile': os.path.basename(live_db_path), 'added': cnt, 'updated': 0, 'removed': 0, 'preserved': 0, 'unchanged': 0}

    conn = sqlite3.connect(live_db_path, timeout=10.0)
    try:
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("ATTACH DATABASE ? AS inc", (incoming_db_path,))
        conn.execute("BEGIN IMMEDIATE")
        conn.execute(
            "INSERT OR IGNORE INTO collections (slug, name, edition, is_primary, sort_order, updated_at) "
            "SELECT slug, name, edition, is_primary, sort_order, updated_at FROM inc.collections"
        )
        conn.execute(
            "UPDATE collections SET "
            "name = (SELECT name FROM inc.collections c2 WHERE c2.slug = collections.slug), "
            "edition = (SELECT edition FROM inc.collections c2 WHERE c2.slug = collections.slug), "
            "is_primary = (SELECT is_primary FROM inc.collections c2 WHERE c2.slug = collections.slug), "
            "sort_order = (SELECT sort_order FROM inc.collections c2 WHERE c2.slug = collections.slug) "
            "WHERE slug IN (SELECT slug FROM inc.collections)"
        )

        inc_slugs = {r[0] for r in conn.execute("SELECT slug FROM inc.collections") if r[0]}
        main_col_by_slug = {r[1]: r[0] for r in conn.execute("SELECT id, slug FROM collections") if r[1]}

        def load_snap(pfx):
            h_rows = conn.execute(
                f"SELECT h.id, h.collection_id, COALESCE(c.slug,''), h.uid, COALESCE(h.number,''), COALESCE(h.title,''), "
                f"COALESCE(h.norm_title,''), h.slide_count, h.has_chorus, h.has_final, h.has_repeats, h.is_custom_edited, "
                f"COALESCE(h.source,'system'), h.sort_order, COALESCE(h.updated_at,'') "
                f"FROM {pfx}hymns h LEFT JOIN {pfx}collections c ON c.id = h.collection_id"
            ).fetchall()
            slides_map = {}
            for s in conn.execute(
                f"SELECT hymn_id, slide_index, COALESCE(slide_role,'verse'), COALESCE(slide_label,''), "
                f"COALESCE(raw_text,''), COALESCE(rendered_html,''), COALESCE(annotations_json,'[]'), COALESCE(updated_at,'') "
                f"FROM {pfx}hymn_slides ORDER BY hymn_id ASC, slide_index ASC"
            ):
                slides_map.setdefault(s[0], []).append(s[1:])
            out = {}
            for r in h_rows:
                sls = slides_map.get(r[0], [])
                fp = _hymn_fingerprint(r[5], r[4], sls)
                out[r[0]] = {'row': r, 'slug': r[2], 'uid': r[3], 'slides': sls, 'fp': fp}
            return out

        live_by_id = load_snap('')
        inc_by_id = load_snap('inc.')
        inc_by_uid = {v['uid']: v for v in inc_by_id.values() if v['uid']}

        handled_uids = set()
        used_ids = set(live_by_id.keys())
        max_id = max(used_ids) if used_ids else 0
        added = updated = removed = preserved = unchanged = 0

        for lid, lh in live_by_id.items():
            r = lh['row']
            uid = lh['uid']
            is_protected = (int(r[11] or 0) != 0) or str(r[12] or '').lower() == 'user'
            if is_protected:
                handled_uids.add(uid)
                preserved += 1
                continue
            if uid in inc_by_uid:
                handled_uids.add(uid)
                ih = inc_by_uid[uid]
                if lh['fp'] == ih['fp'] and lh['slug'] == ih['slug']:
                    unchanged += 1
                    continue
                ir = ih['row']
                t_col = main_col_by_slug.get(ih['slug'], r[1])
                conn.execute(
                    "UPDATE hymns SET collection_id=?, number=?, title=?, norm_title=?, slide_count=?, "
                    "has_chorus=?, has_final=?, has_repeats=?, source=?, sort_order=?, updated_at=? WHERE id=?",
                    (t_col, ir[4], ir[5], ir[6], ir[7], ir[8], ir[9], ir[10], ir[12] or 'system', ir[13], ir[14], lid)
                )
                conn.execute("DELETE FROM hymn_slides WHERE hymn_id=?", (lid,))
                for sl in ih['slides']:
                    conn.execute(
                        "INSERT INTO hymn_slides (hymn_id, slide_index, slide_role, slide_label, raw_text, rendered_html, annotations_json, updated_at) "
                        "VALUES (?,?,?,?,?,?,?,?)",
                        (lid, sl[0], sl[1], sl[2], sl[3], sl[4], sl[5], sl[6])
                    )
                updated += 1
            elif remove_deleted and lh['slug'] in inc_slugs:
                conn.execute("DELETE FROM hymn_slides WHERE hymn_id=?", (lid,))
                conn.execute("DELETE FROM hymns WHERE id=?", (lid,))
                used_ids.discard(lid)
                removed += 1
            else:
                preserved += 1

        any_col = next(iter(main_col_by_slug.values()), 1)
        for ih in inc_by_id.values():
            if ih['uid'] in handled_uids:
                continue
            ir = ih['row']
            t_col = main_col_by_slug.get(ih['slug'], any_col)
            new_id = ir[0] if (ir[0] > 0 and ir[0] not in used_ids) else (max_id + 1)
            max_id = max(max_id, new_id)
            used_ids.add(new_id)
            conn.execute(
                "INSERT INTO hymns (id, collection_id, uid, number, title, norm_title, slide_count, has_chorus, has_final, has_repeats, is_custom_edited, source, sort_order, updated_at) "
                "VALUES (?,?,?,?,?,?,?,?,?,?,0,?,?,?)",
                (new_id, t_col, ir[3], ir[4], ir[5], ir[6], ir[7], ir[8], ir[9], ir[10], ir[12] or 'system', ir[13], ir[14])
            )
            for sl in ih['slides']:
                conn.execute(
                    "INSERT INTO hymn_slides (hymn_id, slide_index, slide_role, slide_label, raw_text, rendered_html, annotations_json, updated_at) "
                    "VALUES (?,?,?,?,?,?,?,?)",
                    (new_id, sl[0], sl[1], sl[2], sl[3], sl[4], sl[5], sl[6])
                )
            added += 1

        has_main_assets = conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='media_assets'").fetchone()
        has_inc_assets = conn.execute("SELECT 1 FROM inc.sqlite_master WHERE type='table' AND name='media_assets'").fetchone()
        if has_main_assets and has_inc_assets:
            conn.execute("INSERT OR IGNORE INTO media_assets (hash, mime_type, ext, data) SELECT hash, mime_type, ext, data FROM inc.media_assets")

        conn.execute("INSERT OR REPLACE INTO app_meta (key, value) SELECT key, value FROM inc.app_meta")
        conn.commit()
        conn.execute("DETACH DATABASE inc")
        return {
            'ok': True,
            'targetFile': os.path.basename(live_db_path),
            'added': added,
            'updated': updated,
            'removed': removed,
            'preserved': preserved,
            'unchanged': unchanged
        }
    except Exception as ex:
        try:
            conn.rollback()
        except Exception:
            pass
        return {'ok': False, 'error': str(ex)}
    finally:
        conn.close()


def list_db_files(primary_db_path):
    data_dir = os.path.dirname(os.path.abspath(primary_db_path))
    out = []
    for fn in sorted(os.listdir(data_dir)):
        if not fn.lower().endswith('.db'):
            continue
        fp = os.path.join(data_dir, fn)
        if not os.path.isfile(fp):
            continue
        hcnt = 0
        cnames = ''
        try:
            rc = sqlite3.connect(f'file:{fp}?mode=ro', uri=True, timeout=3.0)
            hcnt = rc.execute("SELECT COUNT(*) FROM hymns").fetchone()[0]
            cnames = ', '.join(r[0] for r in rc.execute("SELECT name FROM collections ORDER BY sort_order ASC"))
            rc.close()
        except Exception:
            pass
        out.append({'file': fn, 'sizeBytes': os.path.getsize(fp), 'hymnCount': hcnt, 'collections': cnames})
    return out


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
            all_asset_dbs = resolve_cias_db_paths(db_path) + [p for _, p in resolve_user_db_paths(db_path)] + [db_path]
            res = get_media_asset(all_asset_dbs, payload.get('hash', ''))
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
            huid = str(payload.get('uid') or '').strip()
            all_dbs = [db_path] + [p for _, p in resolve_user_db_paths(db_path)] + resolve_cias_db_paths(db_path)
            seen = set()
            deleted_cnt = 0
            for cand in all_dbs:
                ap = os.path.abspath(cand)
                if not cand or ap in seen or not os.path.isfile(cand):
                    continue
                seen.add(ap)
                oc = sqlite3.connect(cand, timeout=5.0)
                try:
                    oc.execute("PRAGMA foreign_keys = ON")
                    if hid > 0:
                        oc.execute("DELETE FROM hymn_slides WHERE hymn_id=?", (hid,))
                        cur_d = oc.execute("DELETE FROM hymns WHERE id=?", (hid,))
                        deleted_cnt += max(0, cur_d.rowcount or 0)
                    elif huid:
                        oc.execute("DELETE FROM hymn_slides WHERE hymn_id IN (SELECT id FROM hymns WHERE uid=?)", (huid,))
                        cur_d = oc.execute("DELETE FROM hymns WHERE uid=?", (huid,))
                        deleted_cnt += max(0, cur_d.rowcount or 0)
                    oc.commit()
                finally:
                    oc.close()
            res = {'ok': True, 'deleted': deleted_cnt > 0}
        elif cmd == 'create_collection':
            name = str(payload.get('name') or '').strip()
            if not name:
                raise ValueError('Nome de pasta inválido.')
            now = datetime.datetime.now(datetime.timezone.utc).isoformat()
            all_dbs = [db_path] + [p for _, p in resolve_user_db_paths(db_path)] + resolve_cias_db_paths(db_path)
            max_id = 2000
            max_ord = 9
            seen = set()
            for cand in all_dbs:
                ap = os.path.abspath(cand)
                if not cand or ap in seen or not os.path.isfile(cand):
                    continue
                seen.add(ap)
                rc_conn = sqlite3.connect(f'file:{cand}?mode=ro', uri=True, timeout=3.0)
                try:
                    row_m = rc_conn.execute("SELECT COALESCE(MAX(id), 0), COALESCE(MAX(sort_order), 0) FROM collections").fetchone()
                    if row_m:
                        max_id = max(max_id, int(row_m[0] or 0))
                        max_ord = max(max_ord, int(row_m[1] or 0))
                except Exception:
                    pass
                finally:
                    rc_conn.close()
            uconn, _, _ = open_writable_user_shard(db_path)
            try:
                new_cid = max_id + 1
                ordv = max_ord + 1
                slug = (re.sub(r'[^a-z0-9]+', '-', normalize_search(name)).strip('-') or 'pasta') + f'-{new_cid}'
                uconn.execute("INSERT INTO collections (id, slug, name, edition, is_primary, sort_order, updated_at) VALUES (?,?,?,?,0,?,?)", (new_cid, slug, name, str(payload.get('edition') or 'user'), ordv, now))
                uconn.commit()
                res = {'ok': True, 'collection': {'id': new_cid, 'slug': slug, 'name': name, 'edition': str(payload.get('edition') or 'user'), 'isPrimary': False, 'sortOrder': ordv}}
            finally:
                uconn.close()
        elif cmd == 'delete_collection':
            cid = int(payload.get('id') or payload.get('collectionId') or 0)
            if cid <= 0:
                res = {'ok': False, 'error': 'ID de pasta inválido.'}
            else:
                all_dbs = [db_path] + [p for _, p in resolve_user_db_paths(db_path)] + resolve_cias_db_paths(db_path)
                seen = set()
                deleted_cnt = 0
                for cand in all_dbs:
                    ap = os.path.abspath(cand)
                    if not cand or ap in seen or not os.path.isfile(cand):
                        continue
                    seen.add(ap)
                    oc = sqlite3.connect(cand, timeout=5.0)
                    try:
                        oc.execute("PRAGMA foreign_keys = ON")
                        oc.execute("DELETE FROM hymn_slides WHERE hymn_id IN (SELECT id FROM hymns WHERE collection_id=?)", (cid,))
                        c1 = oc.execute("DELETE FROM hymns WHERE collection_id=?", (cid,))
                        c2 = oc.execute("DELETE FROM collection_assets WHERE collection_id=?", (cid,))
                        c3 = oc.execute("DELETE FROM collections WHERE id=?", (cid,))
                        deleted_cnt += max(0, c1.rowcount or 0) + max(0, c2.rowcount or 0) + max(0, c3.rowcount or 0)
                        oc.commit()
                    finally:
                        oc.close()
                res = {'ok': True, 'deleted': deleted_cnt > 0, 'id': cid}
        elif cmd == 'rename_collection':
            cid = int(payload.get('id') or payload.get('collectionId') or 0)
            name = str(payload.get('name') or '').strip()
            if cid <= 0 or not name:
                res = {'ok': False, 'error': 'Dados inválidos para renomear pasta.'}
            else:
                now = datetime.datetime.now(datetime.timezone.utc).isoformat()
                all_dbs = [db_path] + [p for _, p in resolve_user_db_paths(db_path)] + resolve_cias_db_paths(db_path)
                seen = set()
                upd_cnt = 0
                for cand in all_dbs:
                    ap = os.path.abspath(cand)
                    if not cand or ap in seen or not os.path.isfile(cand):
                        continue
                    seen.add(ap)
                    oc = sqlite3.connect(cand, timeout=5.0)
                    try:
                        cur_u = oc.execute("UPDATE collections SET name=?, updated_at=? WHERE id=?", (name, now, cid))
                        upd_cnt += max(0, cur_u.rowcount or 0)
                        oc.commit()
                    finally:
                        oc.close()
                res = {'ok': True, 'collection': {'id': cid, 'name': name, 'updated': upd_cnt > 0}}
        elif cmd == 'save_assets':
            cid = int(payload.get('collectionId') or 0)
            now = datetime.datetime.now(datetime.timezone.utc).isoformat()
            target_db = db_path
            for cand in [db_path] + [p for _, p in resolve_user_db_paths(db_path)] + resolve_cias_db_paths(db_path):
                if not cand or not os.path.isfile(cand):
                    continue
                rc_conn = sqlite3.connect(f'file:{cand}?mode=ro', uri=True, timeout=3.0)
                try:
                    if rc_conn.execute("SELECT 1 FROM collections WHERE id=? LIMIT 1", (cid,)).fetchone():
                        target_db = cand
                        break
                except Exception:
                    pass
                finally:
                    rc_conn.close()
            ac = sqlite3.connect(target_db, timeout=5.0)
            try:
                ac.execute("DELETE FROM collection_assets WHERE collection_id=?", (cid,))
                for i, m in enumerate(payload.get('media') or []):
                    ac.execute("INSERT INTO collection_assets (collection_id, asset_type, name, payload_json, sort_order, updated_at) VALUES (?,'media',?,?,?,?)", (cid, str(m.get('name') or 'Mídia'), json.dumps(m, ensure_ascii=False), i, now))
                for i, w in enumerate(payload.get('warnings') or []):
                    ac.execute("INSERT INTO collection_assets (collection_id, asset_type, name, payload_json, sort_order, updated_at) VALUES (?,'warning',?,?,?,?)", (cid, str(w.get('name') or 'Aviso'), json.dumps(w, ensure_ascii=False), i, now))
                ac.commit()
            finally:
                ac.close()
            res = {'ok': True}
        elif cmd == 'list_dbs':
            res = {'ok': True, 'files': list_db_files(db_path)}
        elif cmd == 'merge_db':
            inc_path = str(payload.get('incomingPath') or '')
            target = str(payload.get('target') or 'auto').strip().lower()
            fn_hint = os.path.basename(str(payload.get('fileName') or inc_path)).lower()
            remove_del = bool(payload.get('removeDeleted', True))
            data_dir = os.path.dirname(os.path.abspath(db_path))
            if target in ('', 'auto'):
                if fn_hint.startswith('cias_part2'):
                    target = 'cias_part2.db'
                elif fn_hint.startswith('cias_part1'):
                    target = 'cias_part1.db'
                elif 'sem_animacao' in fn_hint or 'sem-animacao' in fn_hint:
                    target = 'cias_sem_animacao.db'
                elif fn_hint.startswith('user_'):
                    target = fn_hint
                elif fn_hint == 'coletanea.db':
                    target = 'coletanea.db'
                else:
                    tc = sqlite3.connect(inc_path, timeout=3.0)
                    try:
                        row = tc.execute("SELECT slug, is_primary FROM collections LIMIT 1").fetchone()
                        slug = (row[0] or '').lower() if row else ''
                        is_pri = int(row[1] or 0) if row else 0
                        if is_pri == 1 or 'coletanea-2027' in slug:
                            target = 'coletanea.db'
                        elif 'sem-animacao' in slug:
                            target = 'cias_sem_animacao.db'
                        elif 'cias' in slug:
                            target = 'cias_part1.db'
                        else:
                            target = 'user_1.db'
                    finally:
                        tc.close()
            elif target == 'coletanea':
                target = 'coletanea.db'
            elif target == 'cias_sem_animacao':
                target = 'cias_sem_animacao.db'
            elif target == 'user':
                target = 'user_1.db'
            target_path = os.path.join(data_dir, os.path.basename(target))
            res = merge_incoming_database_incremental(target_path, inc_path, remove_deleted=remove_del)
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
