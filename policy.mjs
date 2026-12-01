import fs from 'node:fs/promises';
import path from 'node:path';
export const inside = (root, p) => { const r = path.relative(root,p); return !path.isAbsolute(r) && r !== '..' && !r.startsWith('..'+path.sep); };
const blocked = name => /^(\.git|node_modules|\.env(?:\..*)?|\.ssh|\.aws|\.claude|\.npmrc|credentials|credential)$/i.test(name) || /\.(pem|key|pfx|p12)$/i.test(name);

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

export async function policy(cwd) {
 const root = await fs.realpath(cwd); const refs = new Set();
 let full = false; // full access: every root is writable, not only the project
 async function add(p) { const r=await fs.realpath(path.resolve(root,p)); if (!(await fs.stat(r)).isDirectory()) throw Error('Not a directory'); refs.add(r); return r; }
 async function resolve(p,write=false,missing=false) {
  const abs=path.resolve(root,p); const roots=write&&!full?[root]:[root,...refs];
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
  const base=await resolve(dir); const result=[]; let visited=0;
  for await(const name of fs.glob(pattern,{cwd:base,exclude:p=>p.split(/[\\/]/).some(blocked)})) {
   if(++visited>10000) break;
   try { const file=await resolve(path.join(base,name)); if((await fs.stat(file)).isFile()) result.push(file); } catch {}
   if(result.length>=500) break;
  } return result;
 }
 async function read(p) { const file=await resolve(p); const st=await fs.stat(file); if(!st.isFile()||st.size>512000) throw Error('Not a regular text file under 512 KB'); const b=await fs.readFile(file); if(b.includes(0)) throw Error('Binary file'); return b.toString('utf8'); }
 async function write(p,content,create=false) { const file=await resolve(p,true,create); if(Buffer.byteLength(content)>512000) throw Error('File exceeds 512 KB'); await fs.writeFile(file,content,{flag:create?'wx':'r+'}); if(!create) await fs.truncate(file,Buffer.byteLength(content)); return file; }
 // What remove, rename and mkdir act on: a writable path that is not a root and does not hold one.
 async function target(p,missing=false) { const abs=await resolve(p,true,missing); if([root,...refs].some(r=>inside(abs,r))) throw Error('Cannot change a root directory'); return abs; }
 async function remove(p) { const abs=await target(p); if((await fs.lstat(abs)).isDirectory()) await fs.rmdir(abs); else await fs.unlink(abs); return abs; }
 // The destination must be free, except when only the letter case of the name changes on a file system that ignores case.
 async function rename(from,to) { const a=await target(from), b=await target(to,true); if(path.relative(a,b)!=='' && await fs.lstat(b).catch(()=>null)) throw Error('Destination exists'); await fs.rename(a,b); return b; }
 async function mkdir(p) { const abs=await target(p,true); await fs.mkdir(abs); return abs; }
 return {root,refs,add,resolve,files,read,write,target,remove,rename,mkdir,get full(){return full;},set full(on){full=Boolean(on);}};
}
