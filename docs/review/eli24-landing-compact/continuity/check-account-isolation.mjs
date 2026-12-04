import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

export async function checkAccountIsolation({owner,cluster,aux,topic,users,withService,guest}) {
  await owner.query(`
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
      AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA public, auth TO authenticated;
    ALTER TABLE public.topics ADD UNIQUE (opposition_id,id);
    CREATE TABLE public.user_oppositions(user_id uuid, opposition_id uuid, PRIMARY KEY(user_id,opposition_id));
    GRANT SELECT ON public.user_oppositions, public.topics, public.oppositions TO authenticated;
    CREATE TABLE public.profiles(id uuid PRIMARY KEY,active_opposition_id uuid);
    DROP TABLE public.tests;
  `);
  const root = new URL("../../../../supabase/migrations/",import.meta.url);
  const base = await readFile(new URL("20260714172051_ed4e9c0e-26fa-404c-8ba3-e95c00b203c7.sql",root),"utf8");
  const testDdl = base.match(/CREATE TABLE public\.tests \([\s\S]*?(?=\n-- test_answers)/)?.[0];
  assert.ok(testDdl,"Existing test table definition and its owner policy must be present");
  await owner.query(testDdl);
  await owner.query(await readFile(new URL("20260802105546_v3_1_preparation_profile.sql",root),"utf8"));
  for(const [index,id] of users.entries()) {
    await owner.query("INSERT INTO auth.users(id,email_confirmed_at) VALUES($1,now())",[id]);
    await owner.query("INSERT INTO public.user_oppositions VALUES($1,$2)",[id,aux]);
    await owner.query("INSERT INTO public.tests(user_id,tipo,numero_preguntas,aciertos,completado) VALUES($1,'manual',10,$2,true)",[id,3+index*4]);
    await owner.query("INSERT INTO public.preparation_profiles(user_id,opposition_id,questions_per_session) VALUES($1,$2,$3)",[id,aux,index===0?5:20]);
    await owner.query("INSERT INTO public.topic_self_assessments(user_id,opposition_id,topic_id,estimated_percentage) VALUES($1,$2,$3,$4)",[id,aux,topic,index===0?25:75]);
    await owner.query("INSERT INTO eli24_guest_private.history(user_id,claimed_at,summary) VALUES($1,now(),jsonb_build_object('total',10,'correct',$2::int))",[id,3+index*4]);
  }
  const service=await withService();
  try {
    for(const [index,id] of users.entries()) {
      const session=cluster.getPgClient();
      await session.connect();
      try {
        await session.query("SET ROLE authenticated");
        await session.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[id]);
        const history=await session.query("SELECT user_id,aciertos FROM public.tests");
        assert.deepEqual(history.rows,[{user_id:id,aciertos:3+index*4}]);
        const profile=await session.query("SELECT user_id,questions_per_session FROM public.preparation_profiles");
        assert.deepEqual(profile.rows,[{user_id:id,questions_per_session:index===0?5:20}]);
        const self=await session.query("SELECT user_id,estimated_percentage FROM public.topic_self_assessments");
        assert.deepEqual(self.rows,[{user_id:id,estimated_percentage:index===0?25:75}]);
        assert.equal((await session.query("SELECT has_function_privilege('public.eli24_guest(text,text,jsonb)','EXECUTE') AS rpc")).rows[0].rpc,false);
        assert.equal((await session.query("SELECT has_schema_privilege('eli24_guest_private','USAGE') AS direct")).rows[0].direct,false);
        assert.deepEqual((await guest(service,"history",null,{userId:id})).evaluations,[{total:10,correct:3+index*4}]);
        if(index===0) {
          // A normal update scoped to the visible assessment in this opposition.
          const changed=await session.query("UPDATE public.topic_self_assessments SET estimated_percentage=50 WHERE opposition_id=$1 AND topic_id=$2 RETURNING user_id",[aux,topic]);
          assert.deepEqual(changed.rows,[{user_id:id}]);
        }
      } finally { await session.end(); }
    }
    const totals=await owner.query("SELECT estimated_percentage FROM public.topic_self_assessments ORDER BY user_id");
    assert.deepEqual(totals.rows.map(r=>r.estimated_percentage),[50,75]);
  } finally { await service.end(); }
  console.log("PASS PostgreSQL: dos cuentas con historial, perfil y evaluaciones distintos; solo datos propios, cambio de valoración no afecta a la otra cuenta, y almacenamiento invitado sin acceso directo.");
}
