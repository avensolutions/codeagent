// The spend and call limits (CODEAGENT_BUDGET_USD, CODEAGENT_TURN_USD, CODEAGENT_MAX_CALLS) as numbers.
// '*' or 0 turns a limit off. Setting it is a deliberate choice by the operator to run without that limit, so it is not
// asked about again. No limit is Infinity, so that the comparisons with spend and calls never reach it.
export const NO_LIMIT=Infinity;

// raw is the variable's value. A USD amount must be positive and a count (whole) a whole number of 1 or more.
// Returns null for anything else, including an empty value.
export function parseLimit(raw,{whole=false}={}){
 const text=String(raw??'').trim();
 if(text==='*') return NO_LIMIT;
 if(text==='') return null;
 const n=Number(text);
 if(n===0) return NO_LIMIT;
 if(!Number.isFinite(n)||n<0||(whole&&!Number.isInteger(n))) return null;
 return n;
}
