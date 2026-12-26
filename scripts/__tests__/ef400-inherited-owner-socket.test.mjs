import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import test from 'node:test';

const helper = new URL('../../server/src/ef399InheritedUnixListener.ts', import.meta.url).href;
const child = `const {verifyInheritedUnixListener}=await import(process.argv[1]);
const [expected, result]=process.argv.slice(2);
if(verifyInheritedUnixListener(3, expected)!==(result==='true')) process.exit(9);`;
const makeSocket = `import os,socket,subprocess,sys,tempfile
node,child,helper=sys.argv[1:]
with tempfile.TemporaryDirectory(prefix="ef400-fd-") as tmp:
 p=tmp+"/owner.sock"
 s=socket.socket(socket.AF_UNIX)
 s.bind(p)
 os.dup2(s.fileno(),3,inheritable=True)
 def run(target,want):
  subprocess.run([node,"--experimental-strip-types","--input-type=module","-e",child,helper,target,want],pass_fds=(3,),check=True)
 run(p,"false") # bound but not listening
 s.listen()
 run(p,"true")
 run(tmp+"/not-owner.sock","false")
 s.close()
 s=socket.socket(socket.AF_INET,socket.SOCK_STREAM)
 s.bind(("127.0.0.1",0))
 s.listen()
 os.dup2(s.fileno(),3,inheritable=True)
 run(p,"false") # wrong socket family
`;

test('Linux inherited descriptor must be the exact listening Unix socket', {skip:process.platform!=='linux'}, () => {
  const result = spawnSync('/usr/bin/python3',['-I','-c',makeSocket,process.execPath,child,helper],
    {encoding:'utf8',timeout:10000});
  assert.equal(result.status,0,result.stderr||result.error?.message);
});

test('both Python probes work without inferring a socket family on Python 3.6', () => {
  const listener = readFileSync(new URL(helper), 'utf8');
  const peer = readFileSync(new URL('../../server/src/account-path-dev/freeform-candidate/unix-owner-channel.mjs', import.meta.url), 'utf8');
  for (const source of [listener, peer]) {
    assert.match(source, /socket\.socket\(socket\.AF_UNIX,\s*socket\.SOCK_STREAM,\s*fileno=3\)/);
    assert.match(source, /getsockopt\(socket\.SOL_SOCKET,\s*getattr\(socket,\s*['"]SO_DOMAIN['"],\s*39\)\)/);
    assert.doesNotMatch(source, /socket\.socket\(fileno=3\)/);
  }
  assert.match(peer, /SO_PEERCRED/);
});
