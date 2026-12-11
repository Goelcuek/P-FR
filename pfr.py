"""P-FR companion: runs the P-FR app on this computer with real file access.

Start it with "Start P-FR.cmd" (or: py pfr.py). It serves the app to a Chrome/Edge app window at
http://127.0.0.1:47815/ and does the file work a web page is not allowed to do:
open files in Word/Excel/..., copy folders at Windows speed, list folders, save ZIPs.

Safety:
- listens on 127.0.0.1 only (not reachable from the network)
- every file request needs a random secret that only the app page receives
- every path is kept inside the data folder you chose
- programs and scripts (.exe, .bat, ...) are never started, only shown in Windows Explorer
- stops by itself a few minutes after the app window is closed
Only Python's standard library is used.
"""
import http.server
import json
import mimetypes
import os
import secrets
import shutil
import socket
import socketserver
import subprocess
import sys
import threading
import time
import urllib.parse
import uuid
import webbrowser
import zipfile

VERSION = 1
PORTS = range(47815, 47821)
APP_DIR = os.path.dirname(os.path.abspath(__file__))
TOKEN = secrets.token_urlsafe(24)
IDLE_EXIT = int(os.environ.get('PFR_IDLE_EXIT', '240'))   # seconds without the app window before stopping
STATIC_OK = ('index.html', 'icon.svg', 'manifest.webmanifest')
STATIC_DIRS = ('css', 'js')
BLOCKED = set('.exe .com .bat .cmd .ps1 .psm1 .psd1 .ps1xml .vbs .vbe .js .jse .wsf .wsh .msi .msp .mst .scr .hta .cpl '
              '.lnk .reg .jar .pif .url .scf .inf .dll .sys .appref-ms .application .msc .gadget .settingcontent-ms .chm '
              '.library-ms .search-ms .diagcab .appx .msix .appinstaller .xll .xla .xlam .iso .img .vhd .vhdx .py .pyw'.split())


def user_name():
    try:
        import getpass
        return getpass.getuser()
    except Exception:
        return ''


def config_path():
    if os.environ.get('PFR_CONFIG'):
        return os.environ['PFR_CONFIG']
    base = os.environ.get('APPDATA') or os.path.join(os.path.expanduser('~'), '.config')
    return os.path.join(base, 'P-FR', 'companion.json')


def load_config():
    try:
        with open(config_path(), encoding='utf-8') as f:
            return json.load(f)
    except Exception:
        return {}


def save_config(cfg):
    os.makedirs(os.path.dirname(config_path()), exist_ok=True)
    with open(config_path(), 'w', encoding='utf-8') as f:
        json.dump(cfg, f, indent=2)


CFG = load_config()
LAST_SEEN = time.time()
JOBS = {}
DIALOG_LOCK = threading.Lock()


class ApiError(Exception):
    def __init__(self, msg, name='Error', status=400):
        super().__init__(msg)
        self.name, self.status = name, status


def root():
    r = CFG.get('root')
    if not r or not os.path.isdir(r):
        raise ApiError('The data folder is not set or cannot be reached', 'NotFoundError', 404)
    return os.path.realpath(r)


def inside(base, p):
    try:
        return os.path.commonpath([base, p]) == base
    except ValueError:      # different drives
        return False


def resolve(rel):
    """Data-folder-relative path ('a/b.docx') -> absolute path, refusing anything outside the data folder."""
    base = root()
    parts = [p for p in str(rel or '').replace('\\', '/').split('/') if p not in ('', '.')]
    full = os.path.realpath(os.path.join(base, *parts)) if parts else base
    if not inside(base, full):
        raise ApiError('Refused: outside the data folder', 'SecurityError', 403)
    return full


def rel_of(full):
    base = root()
    full = os.path.realpath(full)
    if not inside(base, full):
        return None
    r = os.path.relpath(full, base)
    return '' if r == '.' else r.replace(os.sep, '/')


def free_path(full, is_dir):
    if not os.path.exists(full):
        return full
    stem, ext = (full, '') if is_dir else os.path.splitext(full)
    k = 2
    while os.path.exists(f'{stem} ({k}){ext}'):
        k += 1
    return f'{stem} ({k}){ext}'


def ask_dialog(kind, **kw):
    """Native Windows dialog (via tkinter). Returns (result, error)."""
    try:
        import tkinter as tk
        from tkinter import filedialog
    except Exception:
        return None, 'nodialog'
    with DIALOG_LOCK:
        try:
            w = tk.Tk()
            w.withdraw()
            w.attributes('-topmost', True)
            w.update()
            if kind == 'dir':
                res = filedialog.askdirectory(parent=w, mustexist=True, **kw)
            else:
                res = filedialog.asksaveasfilename(parent=w, **kw)
            w.destroy()
        except Exception:
            return None, 'nodialog'
    return (os.path.normpath(res) if res else ''), None


def start_file(full, action):
    """Open a file in its program, a folder in Explorer, or show a file selected in Explorer."""
    log = os.environ.get('PFR_TEST_OPEN_LOG')
    if os.path.isfile(full) and os.path.splitext(full)[1].lower() in BLOCKED:
        action = 'show'     # never start programs or scripts
    if log:                 # tests on non-Windows machines
        with open(log, 'a', encoding='utf-8') as f:
            f.write(f'{action}\t{full}\n')
        return
    if sys.platform == 'win32':
        if action == 'show':
            subprocess.Popen(f'explorer /select,"{full}"')
        else:
            os.startfile(full)  # noqa: the file's own program, e.g. Word for .docx
    else:
        subprocess.Popen(['xdg-open', full if action != 'show' else os.path.dirname(full)])


def copy_job(src, dest, job):
    files = []
    for dp, dns, fns in os.walk(src):
        dns[:] = [d for d in dns if not d.startswith('.')]
        for fn in fns:
            if fn.startswith('~$') or fn.lower() in ('thumbs.db', 'desktop.ini'):
                continue
            files.append(os.path.join(dp, fn))
    job['total'] = len(files)
    os.makedirs(dest, exist_ok=True)
    for f in files:
        out = os.path.join(dest, os.path.relpath(f, src))
        try:
            os.makedirs(os.path.dirname(out), exist_ok=True)
            shutil.copy2(f, out)
        except Exception as e:
            job['failed'].append(f'{os.path.basename(f)}: {e}')
        job['done'] += 1
    job['finished'] = True


# ---------------------------------------------------------------- API
def api(op, b):
    global CFG
    if op == 'ping':
        return {'ok': True, 'version': VERSION}
    if op == 'config':
        r = CFG.get('root') or ''
        return {'root': r, 'name': os.path.basename(r.rstrip('\\/')) if r else '', 'reachable': bool(r) and os.path.isdir(r), 'user': user_name()}
    if op == 'choose-root':
        res, err = ask_dialog('dir', title='Choose your P-FR data folder', initialdir=CFG.get('root') or os.path.expanduser('~'))
        if err:
            return {'error': err}
        if not res:
            return {'cancel': True}
        return set_root(res)
    if op == 'set-root':
        return set_root(b.get('path', ''))
    if op == 'clear-root':
        CFG.pop('root', None)
        save_config(CFG)
        return {'ok': True}
    if op == 'stat':
        p = resolve(b.get('path'))
        return {'kind': 'dir' if os.path.isdir(p) else 'file' if os.path.isfile(p) else None}
    if op == 'list':
        p = resolve(b.get('path'))
        if not os.path.isdir(p):
            raise ApiError('Not found', 'NotFoundError', 404)
        out = []
        with os.scandir(p) as it:
            for e in it:
                try:
                    st = e.stat()
                    out.append({'name': e.name, 'dir': e.is_dir(), 'size': 0 if e.is_dir() else st.st_size, 'modified': int(st.st_mtime * 1000)})
                except OSError:
                    pass
        return {'entries': out}
    if op == 'walk':
        p = resolve(b.get('path'))
        out = []
        for dp, dns, fns in os.walk(p):
            for fn in fns:
                f = os.path.join(dp, fn)
                out.append({'rel': os.path.relpath(f, p).replace(os.sep, '/'), 'size': os.path.getsize(f)})
        return {'files': out}
    if op == 'mkdir':
        os.makedirs(resolve(b.get('path')), exist_ok=True)
        return {'ok': True}
    if op == 'remove':
        p = resolve(b.get('path'))
        if p == root():
            raise ApiError('Refused', 'SecurityError', 403)
        if os.path.isdir(p):
            shutil.rmtree(p) if b.get('recursive') else os.rmdir(p)
        elif os.path.exists(p):
            os.remove(p)
        return {'ok': True}
    if op == 'move':
        src, dest = resolve(b.get('src')), resolve(b.get('dest'))
        if not os.path.exists(src):
            raise ApiError('Not found', 'NotFoundError', 404)
        if os.path.exists(dest) and os.path.normcase(src) != os.path.normcase(dest):
            raise ApiError('Already exists', 'InvalidModificationError', 409)
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        shutil.move(src, dest)
        return {'ok': True}
    if op == 'open':
        p = resolve(b.get('path'))
        if not os.path.exists(p):
            raise ApiError('Not found', 'NotFoundError', 404)
        start_file(p, b.get('action') or 'open')
        return {'ok': True}
    if op == 'pick-folder':
        if b.get('path'):     # typed in the app when no dialog is available
            res, err = os.path.normpath(str(b['path']).strip().strip('"')), None
            if not os.path.isdir(res):
                raise ApiError('That folder does not exist: ' + res, 'NotFoundError', 404)
        else:
            res, err = ask_dialog('dir', title=b.get('title') or 'Choose a folder', initialdir=CFG.get('lastPick') or CFG.get('root') or os.path.expanduser('~'))
        if err:
            return {'error': err}
        if not res:
            return {'cancel': True}
        CFG['lastPick'] = res
        save_config(CFG)
        return {'abs': res, 'name': os.path.basename(res.rstrip('\\/')), 'rel': rel_of(res) if CFG.get('root') else None}
    if op == 'import':
        src = os.path.realpath(b.get('abs') or '')
        if not os.path.isdir(src):
            raise ApiError('Folder not found', 'NotFoundError', 404)
        dest = free_path(resolve(b.get('dest')), True)
        if inside(src, dest):
            raise ApiError('Cannot copy a folder into itself', 'InvalidModificationError', 409)
        jid = uuid.uuid4().hex
        job = JOBS[jid] = {'done': 0, 'total': 0, 'failed': [], 'finished': False}
        threading.Thread(target=copy_job, args=(src, dest, job), daemon=True).start()
        return {'job': jid, 'dest': rel_of(dest)}
    if op == 'job':
        job = JOBS.get(b.get('id'))
        if not job:
            raise ApiError('Unknown job', 'NotFoundError', 404)
        return job
    if op == 'zip':
        items = [(resolve(i['path']), i['top']) for i in b.get('items', [])]
        res, err = ask_dialog('save', title='Save ZIP', initialfile=b.get('name') or 'Files.zip', defaultextension='.zip',
                              filetypes=[('ZIP archive', '*.zip')], initialdir=CFG.get('lastZip') or os.path.expanduser('~'))
        if err:
            return {'error': err}
        if not res:
            return {'cancel': True}
        CFG['lastZip'] = os.path.dirname(res)
        save_config(CFG)
        n = 0
        with zipfile.ZipFile(res, 'w', zipfile.ZIP_DEFLATED, compresslevel=1) as z:
            for full, top in items:
                if os.path.isdir(full):
                    for dp, dns, fns in os.walk(full):
                        for fn in fns:
                            if fn.startswith('~$'):
                                continue
                            f = os.path.join(dp, fn)
                            z.write(f, top + '/' + os.path.relpath(f, full).replace(os.sep, '/'))
                            n += 1
                elif os.path.isfile(full):
                    z.write(full, top)
                    n += 1
        return {'saved': res, 'name': os.path.basename(res), 'n': n}
    raise ApiError('Unknown request', 'Error', 404)


def set_root(path):
    path = os.path.normpath(str(path or '').strip().strip('"'))
    if not path or not os.path.isdir(path):
        raise ApiError('That folder does not exist: ' + path, 'NotFoundError', 404)
    CFG['root'] = path
    save_config(CFG)
    return {'root': path, 'name': os.path.basename(path.rstrip('\\/'))}


# ---------------------------------------------------------------- HTTP
class Handler(http.server.BaseHTTPRequestHandler):
    server_version = 'P-FR'
    protocol_version = 'HTTP/1.1'

    def log_message(self, *a):
        pass

    def allowed_host(self):
        host = (self.headers.get('Host') or '').split(':')[0]
        return host in ('127.0.0.1', 'localhost')   # stops other sites reaching us through DNS tricks

    def authorised(self):
        origin = self.headers.get('Origin')
        if origin and urllib.parse.urlparse(origin).hostname not in ('127.0.0.1', 'localhost'):
            return False
        return secrets.compare_digest(self.headers.get('X-PFR-Token') or '', TOKEN)

    def send(self, code, body=b'', ctype='application/json', extra=None):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode()
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def fail(self, e):
        if isinstance(e, ApiError):
            return self.send(e.status, {'error': str(e), 'name': e.name})
        if isinstance(e, FileNotFoundError):
            return self.send(404, {'error': str(e), 'name': 'NotFoundError'})
        if isinstance(e, PermissionError):
            return self.send(403, {'error': str(e), 'name': 'NotAllowedError'})
        return self.send(500, {'error': str(e), 'name': 'Error'})

    def guard(self):
        global LAST_SEEN
        LAST_SEEN = time.time()
        if not self.allowed_host():
            self.send(403, {'error': 'Forbidden'})
            return False
        if self.path.startswith('/api/') and not self.authorised():
            self.send(403, {'error': 'Forbidden', 'name': 'SecurityError'})
            return False
        return True

    def do_GET(self):
        if not self.guard():
            return
        url = urllib.parse.urlparse(self.path)
        try:
            if url.path == '/api/file':
                q = urllib.parse.parse_qs(url.query)
                return self.get_file(q.get('path', [''])[0], int(q.get('from', ['0'])[0] or 0))
            return self.static(url.path)
        except Exception as e:
            return self.fail(e)

    def do_PUT(self):
        if not self.guard():
            return
        url = urllib.parse.urlparse(self.path)
        try:
            if url.path != '/api/file':
                raise ApiError('Unknown request', 'Error', 404)
            q = urllib.parse.parse_qs(url.query)
            full = resolve(q.get('path', [''])[0])
            os.makedirs(os.path.dirname(full), exist_ok=True)
            left = int(self.headers.get('Content-Length') or 0)
            if q.get('append', [''])[0]:
                # Shared change logs: add to the end, in one write
                data = self.rfile.read(left)
                if len(data) != left:
                    raise ApiError('Upload interrupted')
                with open(full, 'ab') as f:
                    f.write(data)
                return self.send(200, {'ok': True, 'size': os.path.getsize(full)})
            tmp = full + '.pfr-part'
            with open(tmp, 'wb') as f:
                while left > 0:
                    chunk = self.rfile.read(min(left, 1 << 20))
                    if not chunk:
                        break
                    f.write(chunk)
                    left -= len(chunk)
            if left:
                os.remove(tmp)
                raise ApiError('Upload interrupted')
            os.replace(tmp, full)
            self.send(200, {'ok': True, 'modified': int(os.path.getmtime(full) * 1000)})
        except Exception as e:
            self.fail(e)

    def do_POST(self):
        if not self.guard():
            return
        try:
            n = int(self.headers.get('Content-Length') or 0)
            body = json.loads(self.rfile.read(n) or b'{}') if n else {}
            self.send(200, api(self.path[len('/api/'):].split('?')[0], body))
        except Exception as e:
            self.fail(e)

    def get_file(self, rel, start=0):
        full = resolve(rel)
        if not os.path.isfile(full):
            raise ApiError('Not found', 'NotFoundError', 404)
        size = os.path.getsize(full)
        start = max(0, min(start, size))     # from: only the part after this byte (shared change logs)
        ctype = mimetypes.guess_type(full)[0] or 'application/octet-stream'
        if ctype.startswith('text/html'):
            ctype = 'text/plain'
        self.send_response(200)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(size - start))
        self.send_header('X-Size', str(size))
        self.send_header('X-Modified', str(int(os.path.getmtime(full) * 1000)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        with open(full, 'rb') as f:
            f.seek(start)
            shutil.copyfileobj(f, self.wfile, 1 << 20)

    def static(self, path):
        path = urllib.parse.unquote(path).lstrip('/') or 'index.html'
        parts = path.split('/')
        if not (path in STATIC_OK or (len(parts) == 2 and parts[0] in STATIC_DIRS)):
            raise ApiError('Not found', 'NotFoundError', 404)
        full = os.path.realpath(os.path.join(APP_DIR, *parts))
        if not inside(APP_DIR, full) or not os.path.isfile(full):
            raise ApiError('Not found', 'NotFoundError', 404)
        with open(full, 'rb') as f:
            data = f.read()
        ctype = mimetypes.guess_type(full)[0] or 'application/octet-stream'
        if ctype.startswith('text/') or full.endswith('.js'):
            ctype += '; charset=utf-8'
        if path == 'index.html':
            # The secret goes only into the app page; other sites cannot read it
            tag = f'<script>window.PFR_COMPANION = {json.dumps({"token": TOKEN, "version": VERSION})};</script>'
            data = data.decode('utf-8').replace('<head>', '<head>\n  ' + tag, 1).encode('utf-8')
        self.send(200, data, ctype)


class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True
    allow_reuse_address = False


def running_on(port):
    try:
        with socket.create_connection(('127.0.0.1', port), timeout=0.5) as s:
            s.sendall(b'GET /index.html HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n')
            return b'PFR_COMPANION' in s.recv(65536 * 4)
    except OSError:
        return False


def open_window(url):
    if os.environ.get('PFR_NO_BROWSER'):
        return
    cands = []
    for env in ('PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'):
        base = os.environ.get(env)
        if base:
            cands += [os.path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'),
                      os.path.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe')]
    for exe in cands:
        if os.path.isfile(exe):
            subprocess.Popen([exe, f'--app={url}'])
            return
    webbrowser.open(url)


def main():
    for port in PORTS:
        if running_on(port):          # already running: just open another window
            open_window(f'http://127.0.0.1:{port}/')
            return
    srv = None
    for port in PORTS:
        try:
            srv = Server(('127.0.0.1', port), Handler)
            break
        except OSError:
            continue
    if not srv:
        sys.exit('No free port for P-FR')
    url = f'http://127.0.0.1:{srv.server_address[1]}/'
    print('P-FR is running at', url, '- close the app window and it stops by itself.', flush=True)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    open_window(url)
    while time.time() - LAST_SEEN < IDLE_EXIT or any(not j['finished'] for j in JOBS.values()):
        time.sleep(5)
    srv.shutdown()


if __name__ == '__main__':
    try:
        main()
    except Exception:
        # Started without a console window: keep the error somewhere it can be read
        import traceback
        os.makedirs(os.path.dirname(config_path()), exist_ok=True)
        with open(os.path.join(os.path.dirname(config_path()), 'companion.log'), 'a', encoding='utf-8') as f:
            f.write(time.strftime('%Y-%m-%d %H:%M:%S ') + traceback.format_exc() + '\n')
        raise
