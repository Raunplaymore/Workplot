"""Workplot local storage. No action without a task-specific preview receipt."""
import argparse
import base64
import collections
import hashlib
import json
import os
import re
import sqlite3
import stat
import subprocess
import zlib
from contextlib import contextmanager
from pathlib import Path

DATA = Path(__file__).resolve().parents[1] / '.local'
EXTERNAL = Path.home() / 'Library/Application Support/Workplot/git-development'
DIRECTORY = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
TARGETS = {'node_modules': 'dependencies', 'dist': 'build',
           '.local/qa-npm/_cacache':'cache', '.local/npm-cache/_cacache': 'cache', '.probe-npm-cache/_cacache': 'cache',
           '.local/probe/offline/_cacache': 'cache', '.local/run-unknown/npm-cache/_cacache': 'cache'}
GIB = 1024 ** 3


@contextmanager
def folder(path, start=None):
    fd = os.open('/', DIRECTORY) if start is None else os.dup(start)
    try:
        for name in Path(path).parts:
            if name == '/' and start is None:
                continue
            if name in ('/', '..'):
                raise ValueError('invalid path')
            child = os.open(name, DIRECTORY, dir_fd=fd)
            os.close(fd)
            fd = child
        yield fd
    finally:
        os.close(fd)


def identity(s):
    return (s.st_dev, s.st_ino)


def signature(path,s):
    # Directory timestamps change when an interrupted removal is resumed.
    detail=() if stat.S_ISDIR(s.st_mode) else (s.st_size,s.st_mtime_ns,s.st_ctime_ns)
    return hashlib.sha256(repr((path,identity(s),s.st_mode,detail)).encode()).digest()


def inventory(fd, digest=None, totals=None, group='workspace', prefix='', device=None, fingerprints=None):
    size = 0
    device = device or os.fstat(fd).st_dev
    with os.scandir(fd) as entries:
        for item in (sorted(entries, key=lambda i:i.name) if digest is not None else entries):
            path = prefix + item.name
            s = item.stat(follow_symlinks=False)
            if s.st_dev != device:
                raise ValueError('mounted directory')
            if digest is not None:
                if item.name in ('.git', '.workplot', 'events.jsonl', 'ui-change-evidence'):
                    raise ValueError('protected content')
                token=signature(path,s)
                digest.update(token)
                if fingerprints is not None:
                    fingerprints.add(token)
            kind = group
            if group == 'workspace':
                if item.name in ('_cacache', 'node_modules', 'dist'):
                    kind = {'_cacache':'cache','node_modules':'dependencies','dist':'build'}[item.name]
                elif item.name == '_logs' or item.name.endswith('.log'):
                    kind = 'logs'
            if group == 'results' and (item.name.endswith('.log') or item.name=='events.jsonl'):
                kind = 'logs'
            if stat.S_ISDIR(s.st_mode):
                with folder(item.name, fd) as child:
                    size += inventory(child, digest, totals, kind, path+'/',device,fingerprints)
            else:
                if digest is not None and not (stat.S_ISREG(s.st_mode) or stat.S_ISLNK(s.st_mode)):
                    raise ValueError('special file')
                size += s.st_size
                if totals is not None:
                    totals[kind] += s.st_size
    return size


def git(path, *args):
    return subprocess.check_output(
        ['git','--no-optional-locks','-c','core.fsmonitor=false','-c','core.hooksPath=/dev/null',
         '-C', str(path), *args], env={'PATH':os.environ['PATH'],'GIT_CONFIG_GLOBAL':'/dev/null',
         'GIT_CONFIG_NOSYSTEM':'1','GIT_TERMINAL_PROMPT':'0'}, timeout=25, stderr=subprocess.DEVNULL).decode().strip()


def validate(w):
    task = w['task']
    path = Path(w['directory'])
    pool = path.parent.parent
    external = EXTERNAL / hashlib.sha256(os.fsencode(DATA)).hexdigest()
    if (not re.fullmatch(r'[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}',task)
        or not re.fullmatch('[0-9a-f]{64}',pool.name)
        or pool.parent not in (external, DATA/'git-development')
        or str(pool/'tasks'/task) != w['directory'] or w['branch'] != 'workplot/'+task):
        raise ValueError('unregistered location')
    with folder(path):
        pass
    return path


def records(db):
    rows = {r['task']:dict(r, runs=[]) for r in db.execute('SELECT * FROM development_worktrees')}
    links = {}
    for r in db.execute("""SELECT r.id, json_extract(record,'$.summary.developmentTaskId') task,
      json_extract(record,'$.summary.status') status, json_extract(record,'$.summary.previousSessionId') parent,
      json_extract(record,'$.summary.requestFiles.workspace') original, json_type(record,'$.retry') retry,
      json_extract(record,'$.summary.isolatedGit') isolated, h.closed, h.expired,h.pending,
      EXISTS(SELECT 1 FROM session_delegations d WHERE d.enabled=1 AND (d.root=r.id OR d.current=r.id))
      OR EXISTS(SELECT 1 FROM failure_monitor f WHERE f.source=r.id OR f.repair=r.id)
      OR EXISTS(SELECT 1 FROM git_queue q WHERE q.run=r.id OR q.task=json_extract(record,'$.summary.developmentTaskId')) busy
      FROM runs r LEFT JOIN session_history h ON r.id=h.id"""):
        links[r['id']]=r
        if r['task'] in rows:
            rows[r['task']]['runs'].append(r)
    protected=set()
    cache_busy=set()
    for r in links.values():
        if r['status'] not in ('completed','stopped') or r['busy'] or r['retry'] or not r['expired'] or r['pending']:
            live = not r['closed'] or not r['expired'] or r['retry'] or r['pending'] or r['status'] not in ('completed','failed','stopped')
            origin = r['task']
            seen=set()
            while r and r['id'] not in seen:
                seen.add(r['id'])
                protected.add(r['task'])
                if live and r['task'] != origin:
                    cache_busy.add(r['task'])
                r=links.get(r['parent'])
    for w in rows.values():
        w['cache_busy']=w['task'] in cache_busy
        w['retained']=w['task'] in protected
    return rows


def reason(w,path):
    if not w['ready'] or w['pending'] or w['dirty_hash'] is not None:
        return 'checkpoint or dirty'
    if not w['runs'] or any(not r['isolated'] or not r['closed'] or r['status'] not in ('completed','stopped')
                            or r['retry'] or r['busy'] for r in w['runs']):
        return 'active, recovery, approval or integration'
    if (path/'.git').is_symlink() or not (path/'.git').is_file():
        return 'invalid worktree'
    common=path.parent.parent/'repo.git'
    with folder(common):
        pass
    if (git(path,'rev-parse','--path-format=absolute','--git-common-dir')!=str(common)
        or git(path,'branch','--show-current')!=w['branch'] or git(path,'rev-parse','HEAD')!=w['head']
        or git(path,'status','--porcelain','--untracked-files=normal','--ignore-submodules=none')):
        return 'changed Git state'
    if w['head']!=w['base']:
        originals={r['original'] for r in w['runs']}
        if len(originals)!=1 or not all(originals):
            return 'unverified merge'
        try:
            git(originals.pop(),'merge-base','--is-ancestor',w['head'],'HEAD')
        except subprocess.CalledProcessError:
            return 'unmerged'
    return 'retained history or successor' if w['retained'] else ''


def snapshot(w,path,name,fingerprints=None):
    if name not in TARGETS or name in CACHE_NAMES or git(path,'ls-files','--',name):
        raise ValueError('tracked or unsupported')
    git(path,'check-ignore','-q','--',name)
    if name=='node_modules':
        lock=path/'package-lock.json'
        hidden=path/'node_modules/.package-lock.json'
        with folder(path/'node_modules'):
            if (hidden.is_symlink() or not hidden.is_file() or lock.is_symlink() or not lock.is_file()
                    or lock.stat().st_size>8*1024**2 or hidden.stat().st_size>8*1024**2):
                raise ValueError('unknown dependency origin')
            packages=json.loads(lock.read_bytes()).get('packages',{})
            installed=json.loads(hidden.read_bytes()).get('packages',{})
            if not packages or not installed:
                raise ValueError('unknown install')
            for key,entry in installed.items():
                if not key.startswith('node_modules/') or entry.get('link') or entry.get('inBundle'):
                    continue
                integrity=entry.get('integrity','')
                if not integrity or packages.get(key,{}).get('integrity')!=integrity:
                    raise ValueError('cannot reproduce install')
                algorithm,encoded=integrity.split('-',1)
                if algorithm not in ('sha512','sha256','sha1'):
                    raise ValueError('unsupported digest')
                h=base64.b64decode(encoded,validate=True).hex()
                source=Path.home()/'.npm/_cacache/content-v2'/algorithm/h[:2]/h[2:4]/h[4:]
                if not source.is_file() or source.resolve()!=source:
                    raise ValueError('offline source missing')
    with folder(path) as root, folder(name,root) as fd:
        st=os.fstat(fd)
        if st.st_dev!=os.fstat(root).st_dev:
            raise ValueError('mount')
        key=hashlib.sha256(repr((w['task'],name,w['head'],identity(st))).encode())
        size=inventory(fd,key,fingerprints=fingerprints)
        return dict(task=w['task'],target=name,bytes=size,receipt=key.hexdigest(),inode=list(identity(st)),reason='ignored '+TARGETS[name]+' in clean registered worktree')


ERRORS=(OSError, ValueError, TypeError, AttributeError, subprocess.SubprocessError)


SHARED_CONTENT = Path.home()/'.npm/_cacache/content-v2'
CACHE_NAMES = tuple(name for name, kind in TARGETS.items() if kind == 'cache')


def cache_scope(w, name):
    path = validate(w)
    if name not in CACHE_NAMES or not w['ready'] or w['pending']:
        raise ValueError('invalid cache or pending checkpoint')
    if not w['runs'] or any(
        not r['isolated'] or not r['closed'] or r['pending'] or r['busy'] or r['retry']
        or r['status'] not in ('completed', 'stopped') for r in w['runs']
    ):
        raise ValueError('active, failed, recovery, approval or integration')
    if w['cache_busy']:
        raise ValueError('active successor')
    common = path.parent.parent/'repo.git'
    with folder(common), folder(path/name/'content-v2'):
        if ((path/'.git').is_symlink() or not (path/'.git').is_file()
                or git(path, 'rev-parse', '--path-format=absolute', '--git-common-dir') != str(common)
                or git(path, 'branch', '--show-current') != w['branch']
                or git(path, 'rev-parse', 'HEAD') != w['head']):
            raise ValueError('changed Git binding')
        if (git(path, 'ls-files', '--', name) or git(path, 'ls-tree', 'HEAD', '--', name)
                or git(path, 'ls-files', '--others', '--exclude-standard', '--', name)):
            raise ValueError('tracked or visible cache')
        git(path, 'check-ignore', '-q', '--', name)
    return path


@contextmanager
def regular_at(parent, name):
    fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_dev != os.fstat(parent).st_dev:
            raise ValueError('not a local regular file')
        yield fd, info
    finally:
        os.close(fd)


def lock_digests(path):
    with folder(path) as root, regular_at(root, 'package-lock.json') as (fd, info):
        if info.st_size > 8 * 1024**2:
            raise ValueError('large lockfile')
        with os.fdopen(os.dup(fd), 'rb') as stream:
            content = stream.read(8 * 1024**2 + 1)
    lock = json.loads(content)
    if not isinstance(lock.get('packages'), dict):
        raise ValueError('unsupported lockfile')
    pinned = set()
    for entry in lock['packages'].values():
        integrity = entry.get('integrity')
        if integrity:
            for sri in integrity.split():
                algorithm, value = sri.split('-', 1)
                pinned.add((algorithm, base64.b64decode(value, validate=True).hex()))
    return hashlib.sha256(content).hexdigest(), pinned


def content_files(fd, device, parts=()):
    depth = len(parts)
    for name in sorted(os.listdir(fd)):
        if depth == 0:
            if name not in ('sha512', 'sha256', 'sha1'):
                continue
        elif depth < 3:
            if not re.fullmatch('[0-9a-f]{2}', name):
                continue
        else:
            length = hashlib.new(parts[0]).digest_size * 2 - 4
            if re.fullmatch('[0-9a-f]{%d}' % length, name):
                yield fd, parts, name
            continue
        try:
            with folder(name, fd) as sub:
                if os.fstat(sub).st_dev == device:
                    yield from content_files(sub, device, parts+(name,))
        except (NotADirectoryError, FileNotFoundError):
            continue


def duplicate_plan(w, name):
    path = cache_scope(w, name)
    lock, pinned = lock_digests(path)
    keep = collections.Counter()
    files = []
    with folder(path/name/'content-v2') as local, folder(SHARED_CONTENT) as shared:
        device = os.fstat(local).st_dev
        if device != path.stat().st_dev or identity(os.fstat(local)) == identity(os.fstat(shared)):
            raise ValueError('invalid cache root')
        roots = (identity(os.fstat(local)), identity(os.fstat(shared)))
        for parent, parts, leaf in content_files(local, device):
            algo, a, b = parts
            expected = a + b + leaf
            if (algo, expected) in pinned:
                keep['locked'] += 1
                continue
            try:
                with folder('/'.join(parts), shared) as other, regular_at(parent, leaf) as (left, ls), regular_at(other, leaf) as (right, rs):
                    if ls.st_nlink != 1 or identity(ls) == identity(rs) or ls.st_size != rs.st_size:
                        keep['linkedOrDifferent'] += 1
                        continue
                    digest = hashlib.new(algo)
                    while True:
                        block = os.read(left, 256*1024)
                        if block != os.read(right, 256*1024):
                            raise ValueError('different bytes')
                        if not block:
                            break
                        digest.update(block)
                    key = '/'.join(parts+(leaf,))
                    if (digest.hexdigest() != expected or os.fstat(left).st_ctime_ns != ls.st_ctime_ns
                            or os.fstat(right).st_ctime_ns != rs.st_ctime_ns):
                        raise ValueError('changed or corrupt')
                    files.append((key, ls.st_size, signature(key,ls).hex(), signature(key,rs).hex()))
            except (OSError, ValueError):
                keep['missingOrUnverified'] += 1
    binding = (w['task'], name, w['head'], lock, roots)
    receipt = hashlib.sha256(json.dumps((binding,files)).encode()).hexdigest()
    return dict(task=w['task'], target=name, files=len(files), bytes=sum(f[1] for f in files),
                kept=dict(keep), receipt=receipt if files else None), files, binding


def duplicate_report(db, only):
    rows = []
    for task, w in records(db).items():
        if only and task != only:
            continue
        try:
            path = validate(w)
        except ERRORS:
            rows.append(dict(task=task, bytes=0, preserve='invalid or missing workspace'))
            continue
        for name in CACHE_NAMES:
            try:
                with folder(path/name/'content-v2'):
                    pass
                rows.append(duplicate_plan(w, name)[0])
            except FileNotFoundError:
                continue
            except NotADirectoryError:
                rows.append(dict(task=task, target=name, bytes=0, preserve='symlink or non-directory'))
            except ERRORS as error:
                rows.append(dict(task=task, target=name, bytes=0,
                                 preserve=str(error) if isinstance(error,ValueError) else type(error).__name__))
    return dict(mode='dry-run', eligibleBytes=sum(row['bytes'] for row in rows), caches=rows)


def remove_duplicates(db, task, name, receipt):
    preview, files, binding = duplicate_plan(records(db)[task], name)
    if not files or preview['receipt'] != receipt:
        raise ValueError('duplicate preview changed')
    for offset in range(0, len(files), 256):
        with db:
            db.execute('BEGIN IMMEDIATE')
            w = records(db)[task]
            path = cache_scope(w, name)
            with folder(path/name/'content-v2') as local, folder(SHARED_CONTENT) as shared:
                roots = (identity(os.fstat(local)), identity(os.fstat(shared)))
                if binding != (task, name, w['head'], lock_digests(path)[0], roots):
                    raise ValueError('cache or lock changed')
                for key, _, left, right in files[offset:offset+256]:
                    prefix, leaf = key.rsplit('/',1)
                    with folder(prefix, local) as parent, folder(prefix, shared) as other:
                        a = os.stat(leaf, dir_fd=parent, follow_symlinks=False)
                        b = os.stat(leaf, dir_fd=other, follow_symlinks=False)
                        if (a.st_nlink != 1 or signature(key,a).hex() != left
                                or signature(key,b).hex() != right):
                            raise ValueError('duplicate replaced')
                        os.unlink(leaf, dir_fd=parent)
    return dict(removedFiles=len(files), logicalBytes=preview['bytes'])


def report(db,only=None):
    totals=collections.Counter()
    tasks=[]
    pools=set()
    warnings=[]
    for task,w in records(db).items():
        if only and only!=task:
            continue
        row={'task':task,'targets':[]}
        tasks.append(row)
        try:
            path=validate(w)
            pools.add(path.parent.parent)
            counts=collections.Counter()
            with folder(path) as fd:
                inventory(fd,totals=counts)
            totals.update(counts)
            row['bytes']=dict(counts)
            if counts['cache']>=512*1024**2 or sum(counts.values())>=GIB:
                warnings.append(task)
            why=reason(w,path)
            row['preserve']=why
            if why and not why.startswith('retained'):
                continue
            for name in TARGETS:
                if name in CACHE_NAMES:
                    continue
                try:
                    with folder(path/name):
                        pass
                    row['targets'].append(snapshot(w,path,name))
                except FileNotFoundError:
                    pass
                except ERRORS as e:
                    row.setdefault('excluded',{})[name]=str(e) if isinstance(e,ValueError) else type(e).__name__
        except ERRORS as e:
            row['preserve']='unsafe or unavailable: '+type(e).__name__
    if not only:
        for path,kind in [(DATA/'runs','results')]+[(pool/'repo.git','git') for pool in pools]:
            try:
                with folder(path) as fd:
                    inventory(fd,totals=totals,group=kind)
            except ERRORS:
                warnings.append('incomplete '+str(path))
        for f in DATA.iterdir():
            if f.name.startswith('studio.sqlite') or f.suffix=='.log':
                totals['logs' if f.suffix=='.log' else 'database']+=f.lstat().st_size
    eligible=sum(t['bytes'] for r in tasks if not r['preserve'] for t in r['targets'])
    return dict(mode='dry-run',logicalBytes=dict(totals),eligibleBytes=eligible,
                retainedBytes=sum(totals.values())-eligible,warnings=warnings,tasks=tasks)


def approve(db,task,name,receipt):
    w=records(db)[task]
    path=validate(w)
    why=reason(w,path)
    if why and not why.startswith('retained'):
        raise ValueError(why)
    target=snapshot(w,path,name)
    if target['receipt']!=receipt:
        raise ValueError('preview changed')
    with db:
        db.execute("""CREATE TABLE IF NOT EXISTS storage_approvals(
            task TEXT, name TEXT, receipt TEXT, inode TEXT, manifest BLOB,
            PRIMARY KEY(task,name))""")
        db.execute('INSERT INTO storage_approvals VALUES(?,?,?,?,NULL)',
                   (task,name,receipt,json.dumps(target['inode'])))
    return 'scheduled' if why else 'approved'


def remove_files(fd,allowed,prefix=''):
    for name in os.listdir(fd):
        s=os.stat(name,dir_fd=fd,follow_symlinks=False)
        if signature(prefix+name,s) not in allowed:
            raise ValueError('unapproved file')
        if stat.S_ISDIR(s.st_mode):
            with folder(name,fd) as child:
                if identity(os.fstat(child))!=identity(s):
                    raise ValueError('directory replaced')
                remove_files(child,allowed,prefix+name+'/')
            os.rmdir(name,dir_fd=fd)
        else:
            os.unlink(name,dir_fd=fd)


def journal(db,item,path,manifest):
    task,name,receipt,inode,_=item
    with db:
        db.execute('BEGIN IMMEDIATE')
        w=records(db)[task]
        if validate(w)!=path or reason(w,path):
            raise ValueError('task state changed')
        if db.execute('UPDATE storage_approvals SET manifest=? WHERE receipt=? AND manifest IS NULL',
                      (manifest,receipt)).rowcount!=1:
            raise ValueError('approval changed')


def clean(db,item):
    task,name,receipt,inode,manifest=item
    if name not in TARGETS or name in CACHE_NAMES or not re.fullmatch('[0-9a-f]{64}',receipt):
        raise ValueError('invalid receipt')
    w=records(db)[task]
    path=validate(w)
    why=reason(w,path)
    if why:
        return why
    stage='.workplot-prune-'+receipt
    if manifest is None:
        tokens=set()
        if snapshot(w,path,name,tokens)['receipt']!=receipt:
            raise ValueError('preview changed')
        manifest=zlib.compress(b''.join(tokens),1)
        journal(db,item,path,manifest)
    raw=zlib.decompress(manifest)
    allowed={raw[i:i+32] for i in range(0,len(raw),32)}
    with folder(path.parent.parent) as pool:
        if stage not in os.listdir(pool) and os.path.lexists(path/name):
            if snapshot(w,path,name)['receipt']!=receipt:
                raise ValueError('preview changed')
        with db:
            db.execute('BEGIN IMMEDIATE')
            w=records(db)[task]
            if validate(w)!=path or reason(w,path) or not db.execute(
                'SELECT 1 FROM storage_approvals WHERE receipt=? AND manifest IS NOT NULL',(receipt,)).fetchone():
                raise ValueError('task state changed')
            if stage not in os.listdir(pool):
                with folder(Path('tasks')/task/Path(name).parent,pool) as parent:
                    leaf=Path(name).name
                    if leaf not in os.listdir(parent):
                        db.execute('DELETE FROM storage_approvals WHERE receipt=?',(receipt,))
                        return 'already absent'
                    with folder(leaf,parent) as source:
                        if list(identity(os.fstat(source)))!=json.loads(inode):
                            raise ValueError('target replaced')
                    if git(path,'ls-files','--',name):
                        raise ValueError('tracked')
                    git(path,'check-ignore','-q','--',name)
                    os.rename(leaf,stage,src_dir_fd=parent,dst_dir_fd=pool)
        with folder(stage,pool) as fd:
            if list(identity(os.fstat(fd)))!=json.loads(inode):
                raise ValueError('unexpected quarantine')
            remove_files(fd,allowed)
        os.rmdir(stage,dir_fd=pool)
    with db:
        db.execute('DELETE FROM storage_approvals WHERE receipt=?',(receipt,))
    return 'removed'


def sweep(db):
    if not db.execute("SELECT 1 FROM sqlite_master WHERE name='storage_approvals'").fetchone():
        return []
    results=[]
    for item in db.execute('SELECT task,name,receipt,inode,manifest FROM storage_approvals').fetchall():
        try:
            status=clean(db,item)
        except ERRORS+(KeyError,sqlite3.Error,zlib.error) as e:
            status='preserved: '+type(e).__name__+(' '+str(e) if isinstance(e,ValueError) else '')
        results.append(dict(task=item['task'],target=item['name'],status=status))
    return results


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--task')
    mode=parser.add_mutually_exclusive_group()
    parser.add_argument('--duplicates',action='store_true')
    mode.add_argument('--remove-duplicates',nargs=2,metavar=('TARGET','RECEIPT'))
    mode.add_argument('--approve',nargs=2,metavar=('TARGET','RECEIPT'))
    mode.add_argument('--cancel',metavar='RECEIPT')
    mode.add_argument('--sweep',action='store_true')
    mode.add_argument('--dry-run',action='store_true')
    options=parser.parse_args()
    writable=options.approve or options.sweep or options.cancel or options.remove_duplicates
    if options.duplicates and writable:
        parser.error('--duplicates is read-only')
    with folder(DATA):
        if (DATA/'studio.sqlite').is_symlink():
            parser.error('invalid database')
    db=sqlite3.connect((DATA/'studio.sqlite').as_uri()+('?mode=rw' if writable else '?mode=ro'),uri=True)
    db.row_factory=sqlite3.Row
    if options.duplicates:
        result=duplicate_report(db,options.task)
    elif options.remove_duplicates:
        if not options.task:
            parser.error('--task is required')
        result=remove_duplicates(db,options.task,*options.remove_duplicates)
    elif options.approve:
        if not options.task:
            parser.error('--task is required')
        result=approve(db,options.task,*options.approve)
    elif options.cancel:
        with db:
            changed=db.execute('DELETE FROM storage_approvals WHERE receipt=? AND manifest IS NULL',
                               (options.cancel,)).rowcount
        result='cancelled' if changed else 'not pending'
    elif options.sweep:
        if options.task:
            parser.error('sweep processes approved receipts only')
        result=sweep(db)
    else:
        result=report(db,options.task)
    print(json.dumps(result,indent=2))
