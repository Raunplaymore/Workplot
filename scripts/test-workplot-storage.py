import importlib.util
import base64
import hashlib
import tarfile
import json
import os
import sqlite3
import subprocess
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('storage',Path(__file__).with_name('workplot-storage.py'))
storage = importlib.util.module_from_spec(spec)
spec.loader.exec_module(storage)


class StorageTest(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root=Path(temp.name).resolve()
        storage.DATA=root/'data'
        storage.EXTERNAL=root/'external'
        self.cache = '.local/npm-cache/_cacache'
        storage.SHARED_CONTENT = root/'shared'
        self.task=str(uuid.uuid4())
        pool=storage.DATA/'git-development'/('a'*64)
        self.path=pool/'tasks'/self.task
        repo=pool/'repo.git'
        original=root/'original'
        original.mkdir()
        self.original=original
        (original/'.gitignore').write_text('node_modules/\n.local/\ndist/\n')
        (original/'code').write_text('preserve')
        (original/'package-lock.json').write_text(json.dumps({'packages':{'node_modules/link':{'link': True}}}))
        self.git(original,'init','-q')
        self.git(original,'add','.')
        self.git(original,'commit','-qm','base')
        head=self.git(original,'rev-parse','HEAD')
        branch='workplot/'+self.task
        self.git(original,'clone','-q','--bare',str(original),str(repo))
        self.git(repo,'worktree','add','-qb',branch,str(self.path),head)
        self.target=self.path/'node_modules'
        self.target.mkdir()
        (self.target/'.package-lock.json').write_text((original/'package-lock.json').read_text())
        (self.target/'link').symlink_to(original)
        self.evidence=storage.DATA/'runs'/'id'
        self.evidence.mkdir(parents=True)
        (self.evidence/'result.md').write_text('preserve')
        (self.evidence/'events.jsonl').write_text('log')
        self.db=sqlite3.connect(storage.DATA/'studio.sqlite')
        self.addCleanup(self.db.close)
        self.db.row_factory=sqlite3.Row
        self.db.executescript("""
            CREATE TABLE development_worktrees(task,directory,branch,base,head,dirty_hash,pending,ready);
            CREATE TABLE runs(id,record);
            CREATE TABLE session_history(id,closed,expired,pending);
            CREATE TABLE git_queue(run,task);
            CREATE TABLE session_delegations(root,current,enabled);
            CREATE TABLE failure_monitor(source,repair);
            INSERT INTO session_history VALUES('id',1,1,NULL);
        """)
        self.db.execute('INSERT INTO development_worktrees VALUES(?,?,?,?,?,NULL,NULL,1)',
                        (self.task,str(self.path),branch,head,head))
        self.db.execute('INSERT INTO runs VALUES(?,?)',('id',self.record('completed')))
        self.db.commit()

    def record(self,status):
        return json.dumps({'summary':{'developmentTaskId':self.task,'status':status,'isolatedGit':True}})

    def git(self,cwd,*args):
        return subprocess.check_output(['git','-c','core.hooksPath=/dev/null','-c','user.name=Test',
            '-c','user.email=test@example.invalid','-c','commit.gpgsign=false',*args],
            cwd=cwd,env={'PATH':os.environ['PATH'],'GIT_CONFIG_GLOBAL':'/dev/null','GIT_CONFIG_NOSYSTEM':'1'}).strip().decode()

    def preview(self):
        return storage.report(self.db)['tasks'][0]

    def approve(self):
        receipt=self.preview()['targets'][0]
        return storage.approve(self.db,self.task,receipt['target'],receipt['receipt'])

    def state(self):
        return (self.git(self.path,'status','--porcelain'),self.git(self.path,'rev-parse','HEAD'),
                self.git(self.original,'status','--porcelain'),(self.original/'code').read_bytes(),
                (self.evidence/'result.md').read_bytes(),(self.evidence/'events.jsonl').read_bytes())

    def test_schedule_and_resume(self):
        before=self.state()
        self.assertEqual(storage.sweep(self.db),[])
        self.db.execute('UPDATE session_history SET expired=0')
        self.assertEqual(self.approve(),'scheduled')
        self.assertIn('retained',storage.sweep(self.db)[0]['status'])
        self.assertTrue(self.target.exists())
        self.db.execute('UPDATE session_history SET expired=1')
        self.db.commit()
        original=os.unlink
        def interrupted(*args,**kwargs):
            original(*args,**kwargs)
            raise OSError('simulated interruption')
        with patch.object(os,'unlink',interrupted):
            self.assertIn('preserved',storage.sweep(self.db)[0]['status'])
        self.db.close()
        self.db=sqlite3.connect(storage.DATA/'studio.sqlite')
        self.addCleanup(self.db.close)
        self.db.row_factory=sqlite3.Row
        self.assertEqual(storage.sweep(self.db)[0]['status'],'removed')
        self.assertEqual(storage.sweep(self.db),[])
        self.assertFalse(self.target.exists())
        self.assertEqual(before,self.state())

    def test_dirty_pending_failed_successor_and_changed_files(self):
        self.approve()
        for status in ('running','waiting','queued','failed'):
            self.db.execute('UPDATE runs SET record=?',(self.record(status),))
            self.assertNotEqual(storage.sweep(self.db)[0]['status'],'removed')
        self.db.execute('UPDATE runs SET record=?',(self.record('completed'),))
        self.db.execute("INSERT INTO git_queue VALUES('id',?)",(self.task,))
        self.assertNotEqual(storage.sweep(self.db)[0]['status'],'removed')
        self.db.execute('DELETE FROM git_queue')
        self.db.execute("INSERT INTO runs VALUES('child',?)",(json.dumps({'summary':{'previousSessionId':'id','status':'running'}}),))
        self.assertIn('retained',storage.sweep(self.db)[0]['status'])
        self.db.execute("DELETE FROM runs WHERE id='child'")
        (self.path/'code').write_text('new')
        self.assertIn('changed Git',storage.sweep(self.db)[0]['status'])
        (self.path/'code').write_text('preserve')
        (self.target/'personal').write_text('do not delete')
        self.assertIn('preview changed',storage.sweep(self.db)[0]['status'])
        self.assertTrue((self.target/'personal').exists())

    def test_symlink_and_path_escape(self):
        self.approve()
        self.target.rename(self.path/'dist')
        self.target.symlink_to(self.original)
        self.assertNotEqual('removed',storage.sweep(self.db)[0]['status'])
        with self.assertRaises(OSError):
            with storage.folder(self.target):
                self.fail('followed a symlink')
        self.assertEqual((self.original/'code').read_text(),'preserve')
        self.db.execute("UPDATE development_worktrees SET directory=directory||'/../outside'")
        self.assertIn('unsafe',self.preview()['preserve'])

    def test_restores_from_offline_cache_after_approved_cleanup(self):
        home=self.original.parent/'home'
        package=home/'package'
        package.mkdir(parents=True)
        (package/'package.json').write_text('{"name":"sample","version":"1.0.0"}')
        (package/'index.js').write_text('module.exports=42')
        with tarfile.open(home/'sample.tgz','w:gz') as archive:
            archive.add(package,arcname='package')
        content=(home/'sample.tgz').read_bytes()
        digest=hashlib.sha512(content).digest()
        h=digest.hex()
        source=home/'.npm/_cacache/content-v2/sha512'/h[:2]/h[2:4]/h[4:]
        source.parent.mkdir(parents=True)
        source.write_bytes(content)
        manifest={'name':'fixture','version':'1.0.0','dependencies':{'sample':'1.0.0'},
                  'scripts':{'build':'node build.js'}}
        lock={'lockfileVersion':3,'packages':{'':manifest,'node_modules/sample':{
            'version':'1.0.0','resolved':'https://registry.npmjs.org/sample/-/sample-1.0.0.tgz',
            'integrity':'sha512-'+base64.b64encode(digest).decode()}}}
        (self.path/'package.json').write_text(json.dumps(manifest))
        (self.path/'package-lock.json').write_text(json.dumps(lock))
        (self.path/'build.js').write_text("process.exit(require('sample')===42?0:1)")
        self.git(self.path,'add','.')
        self.git(self.path,'commit','-qm','locked offline fixture')
        head=self.git(self.path,'rev-parse','HEAD')
        self.db.execute('UPDATE development_worktrees SET base=?,head=?',(head,head))
        self.db.commit()
        with patch.dict(os.environ,{'HOME':str(home),'npm_config_cache':str(home/'.npm'),
                                    'npm_config_offline':'true','npm_config_audit':'false'}):
            def build():
                subprocess.check_output(['npm','ci','--ignore-scripts','--offline'],cwd=self.path)
                subprocess.check_output(['npm','run','build'],cwd=self.path)
            build()
            before=self.state()
            self.approve()
            self.assertEqual(storage.sweep(self.db)[0]['status'],'removed')
            self.assertFalse(self.target.exists())
            self.assertEqual(self.state(),before)
            build()
            self.assertEqual(self.state(),before)
            self.assertEqual(source.read_bytes(),content)

    def cache_item(self, data):
        digest = hashlib.sha512(data).hexdigest()
        key = Path('sha512')/digest[:2]/digest[2:4]/digest[4:]
        local = self.path/self.cache/'content-v2'/key
        other = storage.SHARED_CONTENT/key
        for f in (local, other):
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_bytes(data)
        return local, other

    def duplicates(self):
        return storage.duplicate_report(self.db, self.task)['caches'][0]

    def test_only_duplicates_in_dirty_unmerged_worktree(self):
        (self.path/'code').write_text('branch only')
        self.git(self.path, 'commit', '-qam', 'unmerged')
        self.db.execute("UPDATE development_worktrees SET head=?,dirty_hash='pending-edit'",
                        (self.git(self.path, 'rev-parse', 'HEAD'),))
        self.db.commit()
        (self.path/'code').write_text('my edit')
        self.git(self.path, 'add', 'code')
        (self.path/'code').write_text('more edits')
        local, shared = self.cache_item(b'redundant')
        unique, absent = self.cache_item(b'unique')
        absent.unlink()
        changed, mismatch = self.cache_item(b'123')
        mismatch.write_bytes(b'321')
        linked, copy = self.cache_item(b'linked')
        linked.unlink()
        linked.symlink_to(copy)
        hard, _ = self.cache_item(b'hardlink')
        os.link(hard, self.original.parent/'protected')
        corrupt, bad = self.cache_item(b'wrong')
        corrupt.write_bytes(b'other')
        bad.write_bytes(b'other')
        locked, _ = self.cache_item(b'pinned')
        sri = base64.b64encode(hashlib.sha512(b'pinned').digest()).decode()
        (self.path/'package-lock.json').write_text(json.dumps({'packages':{
            'node_modules/pinned':{'integrity':'sha512-'+sri}}}))
        note = local.parent/'manual.txt'
        note.write_text('keep')
        def evidence():
            return (self.state(), self.git(self.path,'write-tree'), self.git(self.path,'show-ref'),
                    self.git(self.path,'diff'), self.git(self.path,'diff','--cached'),
                    [(p.read_bytes(),p.lstat().st_ino) for p in
                     (shared,unique,changed,linked,copy,hard,corrupt,locked,note,self.target/'.package-lock.json')])
        before = evidence()
        self.assertFalse(self.preview()['targets'])
        plan = self.duplicates()
        self.assertEqual(plan['files'],1)
        self.assertEqual(plan['kept']['locked'],1)
        self.assertTrue(local.exists())
        result = storage.remove_duplicates(self.db,self.task,self.cache,plan['receipt'])
        self.assertEqual(result,{'removedFiles':1,'logicalBytes':9})
        self.assertFalse(local.exists())
        self.assertEqual(evidence(),before)
        self.assertEqual(self.duplicates()['bytes'],0)

    def test_cache_receipt_rechecks_busy_and_shared_file(self):
        local, shared = self.cache_item(b'keep')
        receipt = self.duplicates()['receipt']
        for status in ('running','waiting','failed','queued','unknown'):
            self.db.execute('UPDATE runs SET record=?',(self.record(status),))
            with self.assertRaises(ValueError):
                storage.remove_duplicates(self.db,self.task,self.cache,receipt)
        self.db.execute('UPDATE runs SET record=?',(self.record('completed'),))
        self.db.execute("INSERT INTO runs VALUES('next',?)",(json.dumps({'summary':{
            'previousSessionId':'id','status':'waiting'}}),))
        self.assertIn('successor',self.duplicates()['preserve'])
        self.db.execute("DELETE FROM runs WHERE id='next'")
        self.db.execute("INSERT INTO failure_monitor VALUES('id','repair')")
        self.assertEqual(self.duplicates()['bytes'],0)
        self.db.execute("DELETE FROM failure_monitor")
        shared.write_bytes(b'gone')
        with self.assertRaises(ValueError):
            storage.remove_duplicates(self.db,self.task,self.cache,receipt)
        self.assertTrue(local.exists())

    def test_cache_interruption_requires_new_receipt(self):
        self.cache_item(b'first')
        self.cache_item(b'second')
        receipt = self.duplicates()['receipt']
        unlink = os.unlink
        def interrupt(*args,**kwargs):
            unlink(*args,**kwargs)
            raise OSError('interrupted')
        with patch.object(os,'unlink',interrupt), self.assertRaises(OSError):
            storage.remove_duplicates(self.db,self.task,self.cache,receipt)
        with self.assertRaises(ValueError):
            storage.remove_duplicates(self.db,self.task,self.cache,receipt)
        new = self.duplicates()
        self.assertEqual(new['files'],1)
        storage.remove_duplicates(self.db,self.task,self.cache,new['receipt'])
        self.assertEqual(self.duplicates()['files'],0)

    def test_cache_tracked_and_linked_roots(self):
        local, shared = self.cache_item(b'protected')
        self.git(self.path,'add','-f',str(local))
        self.assertEqual(self.duplicates()['bytes'],0)
        with self.assertRaises(ValueError):
            storage.remove_duplicates(self.db,self.task,'../outside','0'*64)
        source = self.path/self.cache/'content-v2'
        source.rename(source.parent/'saved')
        source.symlink_to(storage.SHARED_CONTENT)
        self.assertEqual(self.duplicates()['bytes'],0)
        self.assertEqual(shared.read_bytes(),b'protected')

    def test_build_only_and_no_recursive_cache_approval(self):
        local, _ = self.cache_item(b'duplicate')
        self.assertNotIn(self.cache, [item['target'] for item in self.preview()['targets']])
        with self.assertRaises(ValueError):
            storage.approve(self.db,self.task,self.cache,'0'*64)
        self.assertTrue(local.exists())
        for name in ['dist']:
            path=self.path/name
            path.mkdir(parents=True)
            (path/'item').write_bytes(b'abc')
            item=next(t for t in self.preview()['targets'] if t['target']==name)
            storage.approve(self.db,self.task,name,item['receipt'])
            self.assertTrue(path.exists())
            self.assertEqual(storage.sweep(self.db)[0]['status'],'removed')
            self.assertFalse(path.exists())
            self.assertTrue(self.target.exists())


if __name__=='__main__':
    unittest.main()
