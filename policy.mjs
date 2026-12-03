import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
export const inside = (root, p) => { const r = path.relative(root,p); return !path.isAbsolute(r) && r !== '..' && !r.startsWith('..'+path.sep); };
const secret = name => /^(\.env(?:\..*)?|\.ssh|\.aws|\.npmrc|credentials|credential)$/i.test(name) || /\.(pem|key|pfx|p12)$/i.test(name);
const blocked = name => secret(name) || /^(\.git|node_modules|\.claude)$/i.test(name);

// Text check behind full access for PowerShell commands: finds a place in a command that points outside the approved
// roots and returns it, or null. It reads the text only. A command can still reach outside the roots through a script
// or program it runs or a path it builds, so this is a guardrail against drifting out of the roots, not a sandbox.
const ELSEWHERE = [
 /(?<![\w.$)\]])\.\.(?![\w.$(\[])/,  // parent directory; not the range operator in 1..5
 /(?<![\w$.\\/~-])~/,                // home directory; not HEAD~1
 /\$(?:HOME|PROFILE|PSHOME)\b|\$\{?env:\w+(?!\w)(?!\s*=)|\[(?:System\.)?Environment\]/i, // home, profile and environment values; setting $env:NAME is fine
 /\b[A-Za-z]{2,}:[\\/]|(?<![\w${])(?:HKLM|HKCU|Env|Cert|WSMan|Registry):/i,             // registry and other non-file drives, URLs
];
// C:\dir, D:, \\server\share, /etc, \Windows. A / or \ that starts a word is read as a path, so the switches of
// Windows programs (cmd /c, msbuild /t:Build) count as outside too.
const ABSOLUTE = /(?<![\w$])[A-Za-z]:(?![\w$])|(?<![^\s'"(=,;{|&>])[\\/]/g;
export function pointsOutside(command, roots) {
 for (const re of ELSEWHERE) { const m = command.match(re); if (m) return m[0]; }
 for (const m of command.matchAll(ABSOLUTE)) {
  const quote = command[m.index-1], rest = command.slice(m.index);
  const text = quote === '"' || quote === "'" ? rest.split(quote)[0] : rest.split(/[\s;|)<>,'"]/)[0];
  if (!roots.some(r => inside(r, path.resolve(roots[0], text)))) return text;
 }
 return null;
}

// Text check behind yolo mode for PowerShell commands: finds what looks like a delete in a command and returns it, or
// null. Like pointsOutside it reads the text only, so a script or program that deletes is not seen. Quoted text is
// searched too, because it can hold a command (cmd /c "del x"), so text that only mentions a delete can be found as well.
const DELETES = [
 /(?<![\w$.\\-])(?:rm|rmdir|rd|ri|del|rimraf|sdelete)(?:\.exe|\.cmd)?(?=$|[\s;|&)}"'`])|\\(?:rm|rmdir|sdelete)\.exe\b/i, // as a word of its own, so not --rm or C:\rd
 /(?:^|[;|&({\n"']|\/c\s)\s*(?:erase|shred|trash)(?=\s)/i,
 /\bRemove-Item\w*/i,
 /\bRemove-(?!(?:Variable|Job|Module|PSSession|Event|TypeData|PSBreakpoint|Alias)\b)[A-Z]\w+/, // other cmdlets as they are usually written, so not a branch named remove-x
 /\b(?:Clear-RecycleBin|Clear-Disk|Format-Volume|Initialize-Disk|diskpart)\b/i,
 /\]::Delete\w*|\.Delete\w*\s*\(|(?:%|\bForEach(?:-Object)?)\s+(?:-MemberName\s+)?['"]?Delete\b/i, // .NET
 /\b(?:rm|rmdir|unlink)\s*\(|\b(?:rmtree|(?:rm|rmdir|unlink|remove)Sync|remove_file|remove_dir(?:_all)?|removedirs)\b|\bos\.(?:remove|rmdir|unlink)\b/i, // node, Python and Rust
 /(?<!\S)--?delete(?:-[\w-]+)?\b|\brobocopy\b[^;|&\n]*\s\/(?:mir|purge)\b/i, // find, rsync, git push, gh pr merge
 /(?:-Method|-X|--request)[\s:=]*['"]?delete\b/i, // HTTP
 /\bgit(?:\.exe)?(?:\s+-[cC]\s+(?:"[^"]*"|'[^']*'|[^\s"']\S*)|\s+-(?![cC]\s)\S+)*\s+(?:clean\b|branch\b[^;|&\n]*\s-d\b|tag\b[^;|&\n]*\s-d\b|worktree\s+remove\b|stash\s+(?:drop|clear)\b|remote\s+remove\b)/i,
 /\b(?:gh|az|aws|gcloud|gsutil|kubectl|helm|databricks|terraform|tofu|docker|podman|reg|sc|schtasks|vssadmin|wmic|wsl)(?:\.exe)?\s[^;|&\n"']*?(?<=\s)[-/]{0,2}(?:delete|destroy|prune|purge|uninstall|unregister|rb)\b/i,
 /\bDELETE\s+FROM\b|\bDROP\s+(?:TABLE|VIEW|SCHEMA|DATABASE|CATALOG|INDEX)\b/i, // SQL
];
export function deletes(command) {
 for (const re of DELETES) { const m = command.match(re); if (m) return m[0].trim(); }
 return null;
}

const SCAN_TIME = 30000; // ms one Glob or Grep may spend listing files, since in yolo mode it can start at a drive root

// mode: 'ask', 'full' (full access: every root is writable, not only the project) or 'yolo' (any directory on the system).
export async function policy(cwd,{scanTime=SCAN_TIME}={}) {
 const root = await fs.realpath(cwd); const refs = new Set();
 const home = await fs.realpath(os.homedir()).catch(()=>os.homedir());
 let mode = 'ask';
 const holding = abs => [root,...refs].filter(r=>inside(r,abs)).sort((a,b)=>b.length-a.length)[0];
 // Yolo mode has no roots to stay in, so links and hard links are no way out of them and are followed. Secrets stay
 // protected, under the name given and under the real one. entry: p names the directory entry itself, which need not
 // exist, and not what a link with that name points to. Returns the real path.
 async function anywhere(p,entry) {
  const abs=path.resolve(root,p);
  if(/^[\\/]{2}[.?][\\/]/.test(abs)) throw Error('Device path');
  const real=entry?path.join(await fs.realpath(path.dirname(abs)),path.basename(abs)):await fs.realpath(abs);
  for(const full of [abs,real]) for(const part of path.relative(holding(full)??path.parse(full).root,full).split(path.sep)) if(secret(part)||part.includes(':')) throw Error('Protected path');
  return real;
 }
 async function add(p) { const r=await fs.realpath(path.resolve(root,p)); if (!(await fs.stat(r)).isDirectory()) throw Error('Not a directory'); refs.add(r); return r; }
 async function resolve(p,write=false,missing=false) {
  if(mode==='yolo') return anywhere(p,missing);
  const full=mode==='full'; const abs=path.resolve(root,p); const roots=write&&!full?[root]:[root,...refs];
  const base=roots.filter(r=>inside(r,abs)).sort((a,b)=>b.length-a.length)[0];
  if(!base) throw Error('Outside approved roots');
  if(write && !full && [...refs].some(r=>r!==root && inside(r,abs))) throw Error('Reference is read only');
  let cur=base; const rel=path.relative(base,abs);
  for(const part of rel.split(path.sep).filter(Boolean)) {
   if(blocked(part)||part.includes(':')) throw Error('Protected path');
   cur=path.join(cur,part);
   try { const st=await fs.lstat(cur); if(st.isSymbolicLink()) throw Error('Links are forbidden'); if(st.isFile() && st.nlink>1 && write) throw Error('Hard-linked file'); }
   catch(e) { if(e.code==='ENOENT' && missing && cur===abs) break; throw e; }
  }
  const parent=await fs.realpath(missing?path.dirname(abs):abs);
  if(!inside(base,parent)) throw Error('Resolved path outside root');
  return abs;
 }
 async function files(dir,pattern='**/*') {
  const base=await resolve(dir); const result=[]; let visited=0; const deadline=Date.now()+scanTime;
  const exclude=p=>{ if(Date.now()>deadline) throw Error(`Stopped after ${scanTime/1000} seconds without finishing. Search a smaller directory`); return p.split(/[\\/]/).some(blocked); };
  for await(const name of fs.glob(pattern,{cwd:base,exclude})) {
   if(++visited>10000) break;
   try { const file=await resolve(path.join(base,name)); if((await fs.stat(file)).isFile()) result.push(file); } catch {}
   if(result.length>=500) break;
  } return result;
 }
 async function read(p) { const file=await resolve(p); const st=await fs.stat(file); if(!st.isFile()||st.size>512000) throw Error('Not a regular text file under 512 KB'); const b=await fs.readFile(file); if(b.includes(0)) throw Error('Binary file'); return b.toString('utf8'); }
 async function write(p,content,create=false) { const file=await resolve(p,true,create); if(Buffer.byteLength(content)>512000) throw Error('File exceeds 512 KB'); await fs.writeFile(file,content,{flag:create?'wx':'r+'}); if(!create) await fs.truncate(file,Buffer.byteLength(content)); return file; }
 // What remove, rename and mkdir act on: a writable path that is not a root and does not hold one. In yolo mode that
 // is a link itself, not what it points to, and home and drive directories are kept like roots.
 async function target(p,missing=false) {
  const yolo=mode==='yolo'; const abs=yolo?await anywhere(p,true):await resolve(p,true,missing);
  if([root,...refs,...(yolo?[home,path.parse(abs).root]:[])].some(r=>inside(abs,r))) throw Error(yolo?'Cannot change a root, home or drive directory, or one that holds it':'Cannot change a root directory');
  if(yolo&&!missing) await fs.lstat(abs);
  return abs;
 }
 async function remove(p,recurse=false) { const abs=await target(p); if(!(await fs.lstat(abs)).isDirectory()) await fs.unlink(abs); else if(recurse) await fs.rm(abs,{recursive:true}); else await fs.rmdir(abs); return abs; }
 // The destination must be free, except when only the letter case of the name changes on a file system that ignores case.
 async function rename(from,to) { const a=await target(from), b=await target(to,true); if(path.relative(a,b)!=='' && await fs.lstat(b).catch(()=>null)) throw Error('Destination exists'); await fs.rename(a,b); return b; }
 async function mkdir(p) { const abs=await target(p,true); await fs.mkdir(abs); return abs; }
 return {root,refs,add,resolve,files,read,write,target,remove,rename,mkdir,get mode(){return mode;},set mode(m){if(!['ask','full','yolo'].includes(m))throw Error(`Unknown access mode: ${m}`);mode=m;}};
}
