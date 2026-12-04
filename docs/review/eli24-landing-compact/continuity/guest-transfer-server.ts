import https from "node:https";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath,pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { createHmac,randomBytes } from "node:crypto";
import { guestResponse } from "../../../../src/server-data/guest-gateway.ts";

const origin="https://127.0.0.1:17943";
const distPath=fileURLToPath(new URL("../../../../dist/",import.meta.url));
const rootPath=fileURLToPath(new URL("../../../../",import.meta.url));
const fileTypes:Record<string,string>={".webp":"image/webp",".ico":"image/x-icon",".js":"application/javascript",".css":"text/css",".png":"image/png"};
const uid="93000000-0000-4000-8000-000000000001";
const opp="00000000-0000-4000-8000-000000000001";
const demoEmail="guest-browser-test@example.invalid";

export async function runBrowserFixture({cluster,owner,topic,keyPath,certPath}:any) {
  const handler=(await import(pathToFileURL(resolve(rootPath,".netlify/functions-internal/server/server.mjs")).href)).default;
  const service=cluster.getPgClient();
  await service.connect(); await service.query("SET ROLE service_role");
  const key=randomBytes(32);
  let browserUser:Record<string,unknown>|null=null;
  let accessToken="";
  let claimCount=0;
  const config={
    origin, identityKey:randomBytes(32).toString("hex"),
    async call(op:string,hash:string,body:object) {
      return (await service.query("select public.eli24_guest($1,$2,$3) as data",[op,hash,body])).rows[0].data;
    },
    async verifiedUser(token:string) {
      return token && token===accessToken && browserUser?.email_confirmed_at ? {id:uid,email:demoEmail}:null;
    },
  };
  const server=https.createServer({key:await readFile(keyPath),cert:await readFile(certPath)},async(req,res)=>{
    const target=new URL(req.url??"/",origin);
    function json(body:unknown,status=200) {res.writeHead(status,{"content-type":"application/json","cache-control":"no-store"});res.end(JSON.stringify(body));}
    async function read() {
      const list: Buffer[]=[];
      for await (const chunk of req) list.push(Buffer.from(chunk));
      return JSON.parse(Buffer.concat(list).toString("utf8"));
    }
    try {
      if(target.pathname==="/api/guest-assessment") {
        const headers=new Headers();
        for(const [name,value] of Object.entries(req.headers)) if(typeof value==="string") headers.set(name,value);
        const body=req.method==="POST"?JSON.stringify(await read()):undefined;
        const reply=await guestResponse(new Request(target,{method:req.method,headers,body}),config);
        const verb=body?JSON.parse(body).action:"read";
        if (["bind","claim","history"].includes(verb)) {
          const info=await reply.clone().json() as {status?:string,evaluations?:unknown[]};
          console.log("QA transferencia",verb,reply.status,info.status??"",info.evaluations?.length??"");
        }
        if (verb==="claim") {
          claimCount += 1;
          // Independently of the browser, the first claim is stored in PostgreSQL.
          // Drop its response and verify the ordinary retry keeps just one row.
          if (claimCount===1) { return json({error:"fixture_response_lost"},503); }
        }
        reply.headers.forEach((value,name)=>res.setHeader(name,value));
        res.writeHead(reply.status);
        res.end(await reply.text());
        return;
      }
      if(target.pathname==="/auth/v1/signup"&&req.method==="POST") {
        const input=await read();
        assert.equal(input.email,demoEmail);
        await owner.query("INSERT INTO auth.users(id,email_confirmed_at) VALUES($1,NULL)",[uid]);
        browserUser={id:uid,email:demoEmail,role:"authenticated",aud:"authenticated",app_metadata:{provider:"email"},user_metadata:{nombre:"Cuenta de prueba"},created_at:new Date().toISOString()};
        return json({user:browserUser});
      }
      if(target.pathname==="/__fixture_confirm"&&req.method==="POST"&&browserUser) {
        await owner.query("UPDATE auth.users SET email_confirmed_at=clock_timestamp() WHERE id=$1",[uid]);
        browserUser.email_confirmed_at=new Date().toISOString();
        const enc=(x:object)=>Buffer.from(JSON.stringify(x)).toString("base64url");
        const exp=Math.floor(Date.now()/1000)+3600;
        const unsigned=enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:uid,role:"authenticated",aud:"authenticated",exp});
        accessToken=unsigned+"."+createHmac("sha256",key).update(unsigned).digest("base64url");
        return json({fragment:new URLSearchParams({access_token:accessToken,refresh_token:randomBytes(32).toString("base64url"),token_type:"bearer",expires_in:"3600",expires_at:String(exp),type:"signup"}).toString()});
      }
      if(target.pathname==="/auth/v1/user") return json(browserUser ?? {},browserUser?200:401);
      if(target.pathname.startsWith("/rest/v1/")) {
        const name=target.pathname.split("/").at(-1);
        if(name==="profiles") return json([{id:uid,nombre:"Cuenta de prueba",active_opposition_id:opp}]);
        if(name==="oppositions") return json([{id:opp,code:"auxiliar-administrativo-sms",name:"Auxiliar Administrativo SMS"}]);
        if(name==="product_tour_states") return json([{user_id:uid,completed_at:"2026-01-01T00:00:00Z",completion_kind:"completed"}]);
        return json([]);
      }
      const filename=resolve(distPath,"."+target.pathname);
      if(filename.startsWith(resolve(distPath)+sep)&&fileTypes[extname(filename)]) {
        const bytes=await readFile(filename);
        res.writeHead(200,{"content-type":fileTypes[extname(filename)]}); res.end(bytes); return;
      }
      const reply=await handler(new Request(target),{});
      reply.headers.forEach((v:string,k:string)=>res.setHeader(k,v));
      res.writeHead(reply.status); res.end(Buffer.from(await reply.arrayBuffer()));
    } catch { if(!res.headersSent)res.writeHead(500,{"content-type":"application/json"});res.end('{"error":"fixture_error"}'); }
  });
  await new Promise<void>((ok,fail)=>server.once("error",fail).listen(17943,"127.0.0.1",ok));
  try {
    const script=fileURLToPath(new URL("./check-browser-transfer.py",import.meta.url));
    const child=spawn("python",[script],{stdio:"inherit",env:{...process.env,ELI24_SYNTHETIC_TOPIC:topic}});
    await new Promise<void>((ok,fail)=>child.on("exit",code=>code===0?ok():fail(Error("Browser fixture failed"))).on("error",fail));
    assert.equal(claimCount,2);
    const entries=(await owner.query("SELECT user_id, summary FROM eli24_guest_private.history")).rows;
    assert.equal(entries.length,1);
    assert.equal(entries[0].user_id,uid);
    assert.equal(entries[0].summary.score,7);
    assert.equal(entries[0].summary.total,10);
    console.log("PASS: one and only one real database history row linked by the integrated browser flow.");
  } finally {server.closeAllConnections(); await new Promise<void>(ok=>server.close(()=>ok())); await service.end();}
}
