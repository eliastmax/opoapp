import https from "node:https";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath,pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { createHmac,randomBytes } from "node:crypto";

const origin="https://127.0.0.1:17943";
const distPath=fileURLToPath(new URL("../../../../dist/",import.meta.url));
const rootPath=fileURLToPath(new URL("../../../../",import.meta.url));
const fileTypes:Record<string,string>={".webp":"image/webp",".ico":"image/x-icon",".js":"application/javascript",".css":"text/css",".png":"image/png"};
const uid="93000000-0000-4000-8000-000000000001";
const opp="00000000-0000-4000-8000-000000000001";
const demoEmail="guest-browser-test@example.invalid";

export async function runBrowserFixture({cluster,owner,topic,keyPath,certPath,selectorOnly=false}:any) {
  const service=cluster.getPgClient();
  await service.connect(); await service.query("SET ROLE service_role");
  const key=randomBytes(32);
  let browserUser:Record<string,unknown>|null=null;
  let accessToken="";
  let claimCount=0;
  // These values exist only in the isolated test process. No DNS or hosted service is used.
  const backend = "https://aaaaaaaaaaaaaaaaaaaa.supabase.co";
  const secretKey = "sb_secret_review_fixture_only";
  const publicKey = "sb_publishable_isolated_fixture";
  const before = globalThis.fetch;
  Object.assign(process.env, {
    OPONEXUS_GUEST_EVAL:"enabled", OPONEXUS_GUEST_ORIGIN:origin,
    SUPABASE_URL:backend, OPONEXUS_GUEST_SUPABASE_KEY:secretKey,
    SUPABASE_PUBLISHABLE_KEY:publicKey, OPONEXUS_GUEST_IDENTITY_KEY:randomBytes(32).toString("hex"),
  });
  let backendCalls=0, verifiedCalls=0;
  globalThis.fetch = async (input, init) => {
    const req=new Request(input,init);
    const url=new URL(req.url);
    assert.equal(url.origin,backend,"No outbound requests: fixture intercepts one origin only");
    if (url.pathname==="/rest/v1/rpc/eli24_guest" && req.method==="POST") {
      assert.equal(req.headers.get("apikey"),secretKey);
      const body=await req.json();
      backendCalls++;
      return Response.json((await service.query("select public.eli24_guest($1,$2,$3) as data",
        [body.p_op,body.p_secret_hash,body.p_body])).rows[0].data);
    }
    if (url.pathname==="/auth/v1/user" && req.method==="GET") {
      assert.equal(req.headers.get("apikey"),publicKey);
      verifiedCalls++;
      if (accessToken && req.headers.get("authorization")==="Bearer "+accessToken && browserUser?.email_confirmed_at)
        return Response.json(browserUser);
      return Response.json({}, {status:401});
    }
    throw Error("Unexpected backend request");
  };
  const entry=(await import(pathToFileURL(resolve(rootPath,".netlify/functions-internal/server/server.mjs")).href)).default;
  const handler=typeof entry==="function" ? entry : entry.fetch.bind(entry);
  const guestRequest=new Request(origin+"/api/guest-assessment");
  process.env.OPONEXUS_GUEST_EVAL="disabled";
  const disabled=await handler(guestRequest,{});
  assert.equal(disabled.status,503);
  assert.equal((await disabled.json()).available,false);
  assert.equal(backendCalls,0);
  process.env.OPONEXUS_GUEST_EVAL="enabled";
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
        const reply=await handler(new Request(target,{method:req.method,headers,body}),{});
        const verb=body?JSON.parse(body).action:"read";
        if (["bind","claim","history"].includes(verb)) {
          const info=await reply.clone().json() as {status?:string,evaluations?:unknown[]};
          console.log("QA transferencia",verb,reply.status,info.status??"",info.evaluations?.length??"");
        }
        if (verb==="claim") {
          claimCount += 1;
          // Independently of the browser, the first claim is stored in PostgreSQL.
          // Drop its response and verify the ordinary retry keeps just one row.
          if (claimCount===1 && process.env.ELI24_FULLLOCAL!=="1") { return json({error:"fixture_response_lost"},503); }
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
        if(process.env.ELI24_FULLLOCAL==="1") {
          if(name==="topics") return json([{id:topic,numero:1,nombre:"Tema ficticio 1",subject_id:null}]);
          if(name==="eli25_get_premium_trial") return json([{can_start:true,is_active:false,started_at:null,expires_at:null}]);
          if(name==="eli25_get_free_quota") throw Error("The unified review must not enable Free 20");
        }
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
    async function runBrowser(name:string,empty=false) {
      const script=fileURLToPath(new URL(name,import.meta.url));
      const child=spawn("python",[script],{stdio:"inherit",env:{...process.env,
        ELI24_SYNTHETIC_TOPIC:topic, ELI24_SELECTOR_EMPTY:empty?"1":"0"}});
      await new Promise<void>((ok,fail)=>child.on("exit",code=>code===0?ok():fail(Error("Browser fixture failed"))).on("error",fail));
    }
    if (selectorOnly) {
      await runBrowser("./check-browser-availability.py");
      await owner.query("UPDATE catalog_maintenance_private.auxiliar_v6_release SET reverted_at=now()");
      await runBrowser("./check-browser-availability.py",true);
      assert.equal(claimCount,0);
      assert.equal(verifiedCalls,0);
      return;
    }
    await runBrowser("./check-browser-transfer.py");
    if(process.env.ELI24_FULLLOCAL==="1") assert.ok(claimCount>=1);
    else assert.equal(claimCount,2);
    assert.ok(backendCalls > 20);
    assert.ok(verifiedCalls >= 2);
    const entries=(await owner.query("SELECT user_id, summary FROM eli24_guest_private.history")).rows;
    assert.equal(entries.length,1);
    assert.equal(entries[0].user_id,uid);
    assert.equal(entries[0].summary.score,7);
    assert.equal(entries[0].summary.total,10);
    console.log("PASS: one and only one real database history row linked by the integrated browser flow.");
  } finally {globalThis.fetch=before; server.closeAllConnections(); await new Promise<void>(ok=>server.close(()=>ok())); await service.end();}
}
