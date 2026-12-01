import {createInterface} from 'node:readline';
import {styleText} from 'node:util';

// Terminals send a paste as one chunk of input and each typed key as its own chunk; Node's readline relies on the same
// to keep Tab completion out of pastes. A line break in a chunk that holds more than a single Enter is therefore pasted,
// as is one in a chunk that arrives within PASTE_GAP ms of a pasted chunk (a long paste can arrive in several chunks).
// Pasted line breaks are kept as part of the input; only an Enter typed after the paste sends it. No other character
// has a meaning: backticks, code fences and the rest of Markdown are passed on as they are. A trailing backslash means
// "continue on the next line" only when it was typed as the last key before Enter, so pasted code and paths that end
// in a backslash are kept. Bracketed paste mode is not used, because Node's readline inserts its markers as text.
// Terminal mode (line editing, echo, paste detection) needs both ends to be a terminal. Input that is piped or
// redirected is read a line at a time: each line is one input, and lines that arrive before they are asked for are
// kept in order for the next reads, including after the input has ended.
export const PASTE_GAP=50;
export const CONTINUATION='... ';
const ENTER=/^(\r\n?|\n)$/;

// Drops blank lines around the input but keeps the first line's indentation, which matters in Markdown (an indented
// line is a code block). command is the input when it is a single line that starts with "/", otherwise ''.
export function parseInput(raw){
 const text=raw.replace(/^\s*\n/,'').trimEnd(),line=text.trim();
 return {text,command:!line.includes('\n')&&line.startsWith('/')?line:''};
}

// promptStyle and inputStyle are styleText formats, such as 'yellow', for the prompts (including the continuation prompt)
// and for what the user types or pastes. The input style starts at the end of the prompt and ends once the input is
// complete or cleared, so readline's own echo of the input is colored. readline ignores escape codes when it works out
// the prompt width. styleText leaves out the codes when the output does not take colors (not a terminal, NO_COLOR).
export function promptReader({input=process.stdin,output=process.stdout,pasteGap=PASTE_GAP,promptStyle=null,inputStyle=null}={}){
 const paint=(format,text)=>format?styleText(format,text,{stream:output}):text;
 const [startInput,endInput]=paint(inputStyle,'\0').split('\0');
 const showPrompt=prompt=>paint(promptStyle,prompt)+startInput;
 const endColor=()=>{if(endInput)output.write(endInput);};
 // readline decides from the output alone, which treats input piped into a terminal session as typed keys.
 const rl=createInterface({input,output,terminal:Boolean(input.isTTY&&output.isTTY)});
 const piped=!input.isTTY,queued=[]; // queued: piped lines not yet asked for
 let pasting=false,lastPaste=-Infinity,backslashTyped=false,ended=false,current=null; // current: the prompt being answered
 let interrupt=null; // set while something that Ctrl+C should stop is running
 const onData=chunk=>{
  const s=String(chunk),now=Date.now();
  pasting=rl.terminal&&((/[\r\n]/.test(s)&&!ENTER.test(s))||now-lastPaste<pasteGap);
  if(pasting) lastPaste=now;
  if(!ENTER.test(s)) backslashTyped=rl.terminal&&s==='\\';
 };
 input.prependListener('data',onData); // runs before readline turns the chunk into lines
 const finish=value=>{const {resolve}=current;current=null;endColor();resolve(value);};
 const more=()=>{rl.setPrompt(showPrompt(CONTINUATION));rl.prompt(true);};
 rl.on('line',line=>{
  // Typed input while no prompt is shown, such as during a model call, is ignored; piped input is kept for later.
  if(!current){if(piped)queued.push(line);return;}
  if(pasting){current.lines.push(line);more();}
  else if(backslashTyped&&line.endsWith('\\')){backslashTyped=false;current.lines.push(line.slice(0,-1));more();}
  else{current.lines.push(line);finish(current.lines.join('\n'));}
 });
 // Ctrl+C clears the input entered so far; on an empty prompt it ends input, as readline does by default. While no
 // prompt is shown and an interrupt handler is set, it calls the handler instead.
 rl.on('SIGINT',()=>{
  if(!current&&interrupt){interrupt();return;}
  if(!current||(!current.lines.length&&!rl.line)){rl.close();return;}
  current.lines=[];
  rl.write(null,{ctrl:true,name:'e'});rl.write(null,{ctrl:true,name:'u'});
  endColor();
  output.write(`${styleText('dim','(input cleared)',{stream:output})}\n`);
  rl.setPrompt(current.prompt);rl.prompt();
 });
 rl.on('close',()=>{ended=true;input.off('data',onData);if(current)finish(null);});
 return {
  // Resolves with the input, its lines joined with \n, or with null once input has ended (Ctrl+C or Ctrl+D on an
  // empty prompt, or the end of piped input after its last line has been read).
  read:prompt=>{
   // Piped input is not echoed, so a queued line is answered after its prompt is shown, as a waiting read would be.
   if(queued.length){output.write(paint(promptStyle,prompt));return Promise.resolve(queued.shift());}
   if(ended) return Promise.resolve(null);
   return new Promise(resolve=>{current={prompt:showPrompt(prompt),lines:[],resolve};rl.setPrompt(current.prompt);rl.prompt();});
  },
  // fn is called for Ctrl+C while no prompt is shown, in place of ending input; null restores that.
  onInterrupt:fn=>{interrupt=fn;},
  close:()=>rl.close(),
 };
}
