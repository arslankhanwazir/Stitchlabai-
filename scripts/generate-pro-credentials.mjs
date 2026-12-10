#!/usr/bin/env node
import {createHash,randomBytes} from "node:crypto";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
const output=resolve(process.cwd(),"private-pro-credentials"),force=process.argv.includes("--force"),arg=process.argv.find(v=>v.startsWith("--count=")),count=arg?Number(arg.split("=")[1]):32;
if(!Number.isInteger(count)||count<1||count>200)throw new Error("Use --count=1..200.");
try{await readFile(resolve(output,"codes-to-issue.txt"));if(!force)throw new Error("private-pro-credentials already exists. Use --force only when intentionally rotating all codes.");}catch(e){if(e.code!=="ENOENT")throw e;}
const normalize=v=>v.toUpperCase().replace(/[^A-Z0-9]/g,"");
const codes=Array.from({length:count},()=>"SLP-"+randomBytes(16).toString("hex").toUpperCase());
const hashes=codes.map(code=>createHash("sha256").update(normalize(code),"utf8").digest("hex"));
const tokenSecret=randomBytes(48).toString("base64url");
await mkdir(output,{recursive:true});
await writeFile(resolve(output,"codes-to-issue.txt"),codes.join("\n")+"\n",{mode:0o600});
await writeFile(resolve(output,"hashes.json"),JSON.stringify(hashes,null,2)+"\n",{mode:0o600});
await writeFile(resolve(output,"token-secret.txt"),tokenSecret+"\n",{mode:0o600});
console.log("Generated "+count+" new Pro access codes in the Git-ignored private-pro-credentials/ directory.");
console.log("Set hashes.json as PRO_ACCESS_CODES_SHA256 and token-secret.txt as PRO_TOKEN_SECRET in Cloudflare Pages.");
console.log("Send codes-to-issue.txt only to verified paid customers. Never commit or host the plaintext file.");
