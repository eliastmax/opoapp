import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const {Client}=createRequire(resolve(process.env.ELI25_PG_TEST_DEPS,'package.json'))('pg');
export default class DockerFixture {
 constructor({user,password,port}) { this.config={host:'127.0.0.1',user,password,port,database:'postgres',connectionTimeoutMillis:1500}; this.name='oponexus-eli24-review-'+randomBytes(6).toString('hex'); }
 getPgClient(){return new Client(this.config);}
 async initialise(){}
 async start(){
   execFileSync('docker',['run','--rm','-d','--pull=never','--name',this.name,'-p','127.0.0.1:'+this.config.port+':5432','-e','POSTGRES_PASSWORD','postgres:17.12-bookworm'],{env:{...process.env,POSTGRES_PASSWORD:this.config.password},stdio:'pipe',timeout:15000});
   try{
    for(let i=0;i<35;i++){
      const c=this.getPgClient();
      try {await c.connect(); await c.query('SELECT 1'); return;} catch {} finally {await c.end().catch(()=>{});}
      await sleep(500);
    }
    throw Error('PostgreSQL de revision no respondio en la interfaz local');
   } catch(e) {await this.stop(); throw e;}
 }
 async stop(){execFileSync('docker',['stop','-t','2',this.name],{stdio:'pipe',timeout:12000});}
}
