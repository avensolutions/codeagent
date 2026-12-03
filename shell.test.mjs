import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {findPowerShell,runCommand,removeCommand,outputBuffer,visible,noControls} from './shell.mjs';

const shell=findPowerShell();
const skip=shell?false:'PowerShell is not installed';
const run=(command,options={})=>runCommand({exe:shell.exe,command,cwd:process.cwd(),timeout:60,...options}).done;
const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
const ESC=String.fromCharCode(27),RLO=String.fromCodePoint(0x202e),ZWJ=String.fromCodePoint(0x200d);

test('visible shows control and invisible formatting characters by code point',()=>{
 assert.equal(visible(`rm a${ESC}[8m b${RLO}c`),'rm a<U+001B>[8m b<U+202E>c');
 assert.equal(visible('one\r\ntwo\n\tthree\rfour'),'one\ntwo\n\tthree<U+000D>four');
 assert.equal(visible(`zero${String.fromCodePoint(0x200b)}width${String.fromCodePoint(0x2028)}line`),'zero<U+200B>width<U+2028>line');
 assert.equal(visible('plain text with accents: caf\xe9'),'plain text with accents: caf\xe9');
});

test('noControls shows control characters only',()=>{
 assert.equal(noControls(`a${ESC}[0mb${ZWJ}c\n\td`),`a<U+001B>[0mb${ZWJ}c\n\td`);
});

test('outputBuffer keeps the start and the end of long output',()=>{
 const b=outputBuffer(5,4);
 for(const part of ['abc','defgh','ijklmnopqrst','uvwxyz']) b.add(part);
 assert.equal(b.text(),'abcde\n[... 17 characters of output omitted ...]\nwxyz');
 const short=outputBuffer(5,4);
 short.add('abcdefg');
 assert.equal(short.text(),'abcdefg');
 const colored=outputBuffer();
 colored.add(`${ESC}[31mred${ESC}[0m\r\nnext\r\n`);
 assert.equal(colored.text(),'red\nnext');
});

test('a command returns its output and exit code',{skip},async()=>{
 const r=await run('Write-Output hello');
 assert.deepEqual([r.output,r.exitCode,r.timedOut,r.stopped],['hello',0,false,false]);
 assert.equal((await run('"before"; exit 3')).exitCode,3);
});

test('quotes, line breaks and other special characters reach PowerShell unchanged',{skip},async()=>{
 const text='double "quoted" \'single\' back\\slash trailing\\" %PATH% ^ & | < > ; ` $x \\';
 const r=await run(`$s=@'\n${text}\n'@\n[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($s))`);
 assert.equal(Buffer.from(r.output,'base64').toString('utf8'),text);
});

test('removeCommand deletes exactly the path it names',{skip},async()=>{
 const tmp=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'codeagent-shell-')));
 try{
  // wildcards, quotes (straight and curly), a subexpression and a separator, which must all be taken literally
  const names=['[ab].txt',"it's.txt",`curly${String.fromCodePoint(0x2019)}.txt`,'$(1+1) `n; x.txt','dir'];
  for(const name of names.slice(0,-1)) await fs.writeFile(path.join(tmp,name),'');
  await fs.mkdir(path.join(tmp,'dir'));await fs.writeFile(path.join(tmp,'dir','x.txt'),'');
  for(const name of ['a.txt','keep.txt']) await fs.writeFile(path.join(tmp,name),'');
  const command=names.map(name=>removeCommand({path:path.join(tmp,name),dir:name==='dir'})).join('\n');
  const r=await run(command);
  assert.deepEqual([r.output,r.exitCode],['',0]);
  assert.deepEqual((await fs.readdir(tmp)).sort(),['a.txt','keep.txt']);
 }finally{await fs.rm(tmp,{recursive:true,force:true});}
 assert.equal(removeCommand({path:"C:\\it's",dir:true}),"Remove-Item -LiteralPath 'C:\\it''s' -Recurse -Force");
});

test('output that is not ASCII arrives as written',{skip},async()=>{
 const text=`h\xe9llo ${String.fromCodePoint(0x2714)} ${String.fromCodePoint(0x65e5)}`;
 assert.equal((await run(`Write-Output '${text}'`)).output,text);
});

test('errors are plain text, with stdout, and the command starts in the given directory',{skip},async()=>{
 const tmp=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'codeagent-shell-')));
 try{
  const r=await run('(Get-Location).Path; Get-Item nosuchfile-xyz; "after"',{cwd:tmp});
  assert.ok(r.output.startsWith(tmp));
  assert.match(r.output,/nosuchfile-xyz/);
  assert.match(r.output,/after$/);
  assert.ok(!r.output.includes('CLIXML')&&!r.output.includes(ESC));
 }finally{await fs.rm(tmp,{recursive:true,force:true});}
});

test('there is no interactive input',{skip},async()=>{
 const r=await run('Read-Host "name"');
 assert.equal(r.exitCode,1);
 assert.match(r.output,/NonInteractive/);
});

test('a command that runs past its timeout is stopped, with what it started',{skip},async()=>{
 const t0=Date.now();
 const r=await run(`"started"; & '${shell.exe}' -NoProfile -Command '$PID; Start-Sleep 60'`,{timeout:4});
 assert.equal(r.timedOut,true);
 assert.ok(Date.now()-t0<20000);
 const pid=Number(r.output.split('\n')[1]);
 assert.ok(r.output.startsWith('started')&&pid>0,`output was ${JSON.stringify(r.output)}`);
 await sleep(1000);
 assert.equal(alive(pid),false);
});

test('stop ends a running command',{skip},async()=>{
 const command=runCommand({exe:shell.exe,command:'"started"; Start-Sleep 60',cwd:process.cwd(),timeout:60});
 await sleep(3000);
 command.stop();
 const r=await command.done;
 assert.deepEqual([r.stopped,r.timedOut,r.output],[true,false,'started']);
 assert.ok(r.seconds<20);
});

test('a process left running in the background does not hold the command open',{skip},async()=>{
 const r=await run(`$p=Start-Process -NoNewWindow -PassThru '${shell.exe}' -ArgumentList '-NoProfile','-Command','Start-Sleep 30'; $p.Id`,{timeout:25});
 const pid=Number(r.output);
 try{
  assert.deepEqual([r.exitCode,r.timedOut],[0,false]);
  assert.ok(r.seconds<15,`took ${r.seconds}s`);
 }finally{if(pid>0&&alive(pid))process.kill(pid);}
});
