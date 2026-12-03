import {spawn,execFile,execFileSync} from 'node:child_process';
import {stripVTControlCharacters} from 'node:util';

export const DEFAULT_TIMEOUT=120,MAX_TIMEOUT=600; // seconds one command may run
// The command is one argument on the command line, which Windows limits to 32,767 characters after quoting.
export const MAX_COMMAND=8000;
const HEAD=10000,TAIL=20000; // characters of output kept from the start and from the end
const GRACE=2000;            // ms to wait for the output pipes to close once the command has exited or been killed
// The command follows -Command as plain text. -EncodedCommand is not used: Windows PowerShell 5.1 then writes errors as XML.
const ARGS=['-NoLogo','-NoProfile','-NonInteractive','-Command'];
// Runs before each command: no progress records in the output, and what PowerShell writes is UTF-8 without a byte order
// mark. It is a line of its own, so that an error does not quote it; the command therefore starts at line 2.
const PRELUDE="$ProgressPreference='SilentlyContinue';[Console]::OutputEncoding=New-Object System.Text.UTF8Encoding $false\n";

// PowerShell 7+ (pwsh) is preferred; Windows PowerShell 5.1 is the fallback on Windows. null when neither runs.
export function findPowerShell(){
 for(const exe of process.platform==='win32'?['pwsh.exe','powershell.exe']:['pwsh']){
  try{
   const version=execFileSync(exe,[...ARGS,'$PSVersionTable.PSVersion.ToString()'],{encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:15000,windowsHide:true}).trim();
   if(version) return {exe,version};
  }catch{}
 }
 return null;
}

// What the operator approves must be what runs: control and invisible formatting characters, which a terminal would
// act on or hide, are shown by their code point, such as <U+202E>. Line breaks and tabs are kept.
const codePoint=c=>`<U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4,'0')}>`;
export const visible=text=>text.replace(/\r\n/g,'\n').replace(/(?![\n\t])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,codePoint);
// For the model's own text, where formatting characters are part of some scripts and emoji: only control characters,
// such as the escape that starts a terminal sequence, are shown by their code point.
export const noControls=text=>text.replace(/(?![\n\t])\p{Cc}/gu,codePoint);

// The delete that the operator can paste into a PowerShell terminal. PowerShell takes curly single quotes as quotes too,
// so they are doubled like the straight one. -Force covers hidden and read-only files, which codeagent deletes as well.
export const removeCommand=({path,dir})=>`Remove-Item -LiteralPath '${path.replace(/['\u2018\u2019\u201a\u201b]/g,'$&$&')}'${dir?' -Recurse':''} -Force`;

// Keeps the start and the end of the output, so a long run cannot fill the conversation or memory.
export function outputBuffer(head=HEAD,tail=TAIL){
 let start='',end='',total=0;
 return {
  add(s){total+=s.length;const room=head-start.length;if(room>0){start+=s.slice(0,room);s=s.slice(room);}end+=s;if(end.length>tail*2)end=end.slice(-tail);},
  text(){
   const last=end.slice(-tail),omitted=total-start.length-last.length;
   const all=omitted>0?`${start}\n[... ${omitted} characters of output omitted ...]\n${last}`:start+last;
   return stripVTControlCharacters(all).replace(/\r\n?/g,'\n').toWellFormed().trim();
  }
 };
}

// The command and everything it started. On Windows the command runs without a console of its own to signal.
function killTree(child){
 if(process.platform==='win32') execFile('taskkill',['/pid',String(child.pid),'/T','/F'],{windowsHide:true},e=>{if(e)child.kill();});
 else try{process.kill(-child.pid,'SIGKILL');}catch{child.kill('SIGKILL');}
}

// Runs one command in a new PowerShell process, without a profile, a console window or input. stdout and stderr are
// collected together in the order they arrive. done resolves with {output, exitCode, timedOut, stopped, seconds} and
// never rejects; stop() ends the command early. The timeout is in seconds.
export function runCommand({exe,command,cwd,timeout=DEFAULT_TIMEOUT}){
 const t0=Date.now(),out=outputBuffer();
 let exitCode=null,exited=false,why=null,settled=false,finish;
 const done=new Promise(resolve=>finish=resolve);
 const child=spawn(exe,[...ARGS,PRELUDE+command],{cwd,stdio:['ignore','pipe','pipe'],windowsHide:true,detached:process.platform!=='win32'});
 const settle=()=>{
  if(settled) return;
  settled=true;clearTimeout(timer);child.stdout.destroy();child.stderr.destroy();
  finish({output:out.text(),exitCode,timedOut:why==='timeout',stopped:why==='stopped',seconds:(Date.now()-t0)/1000});
 };
 // A process the command left running can hold the output pipes open, so they are not waited for longer than GRACE.
 const end=reason=>{if(settled||exited||why)return;why=reason;killTree(child);setTimeout(settle,GRACE).unref();};
 const timer=setTimeout(()=>end('timeout'),timeout*1000);
 for(const stream of [child.stdout,child.stderr]){stream.setEncoding('utf8');stream.on('data',d=>out.add(d));}
 child.on('error',e=>{out.add(`Could not start ${exe}: ${e.message}`);settle();});
 child.on('exit',code=>{exited=true;exitCode=code;setTimeout(settle,GRACE).unref();});
 child.on('close',settle);
 return {done,stop:()=>end('stopped')};
}
