"""Rehearse release races with separate psql sessions on a fresh isolated fixture."""

from contextlib import contextmanager
import json
from pathlib import Path
import subprocess
import sys

LEARNER = "b6e10000-0000-4000-8000-000000000002"
TEST = "b6e10000-3000-4000-8000-000000000001"
QUESTION = "SMS-T02-0124"
APPLY = """
    SELECT catalog_maintenance_private.auxiliar_v6_apply(
      payload, catalog_maintenance_private.v6_bundle_fingerprint(payload), true)
    FROM bundle;
"""
ASSIGN = f"""
    INSERT INTO public.test_answers (user_id, test_id, question_id, orden)
    SELECT '{LEARNER}', '{TEST}', id, 1 FROM public.questions WHERE codigo = '{QUESTION}';
"""


def psql(sql, *, check=True):
    return subprocess.run(
        ["psql", "-XAtq", "-v", "ON_ERROR_STOP=1"], input="\\set VERBOSITY verbose\n" + sql,
        text=True, capture_output=True, timeout=60, check=check,
    )


@contextmanager
def session(sql):
    process = subprocess.Popen(
        ["psql", "-XAtq", "-v", "ON_ERROR_STOP=1"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
        stderr=subprocess.PIPE, text=True,
    )
    try:
        process.stdin.write("\\set VERBOSITY verbose\n" + sql + "\n\\echo ready\n")
        process.stdin.flush()
        if process.stdout.readline().strip() != "ready":
            raise RuntimeError("The concurrency fixture did not reach its barrier.")
        yield process
    finally:
        if process.poll() is None:
            process.kill()
        process.communicate(timeout=10)


def expect_error(process_result, sqlstate, name):
    if process_result.returncode == 0 or f"{sqlstate}:" not in process_result.stderr:
        raise RuntimeError(f"{name}: expected {sqlstate}, got {process_result.stderr}")
    print(f"PASS: {name}")


def main():
    if not Path("bundle.csv").is_file():
        raise SystemExit("Run in the private directory that contains bundle.csv, on a fresh isolated fixture.")
    setup = f"""
        DO $$
        BEGIN
          IF (SELECT count(*) FROM public.questions) <> 4438
             OR (SELECT count(*) FROM auth.users) <> 3
             OR NOT EXISTS (SELECT FROM auth.users WHERE id = '{LEARNER}')
             OR EXISTS (SELECT FROM catalog_maintenance_private.auxiliar_v6_release) THEN
            RAISE EXCEPTION 'A fresh isolated rehearsal fixture is required';
          END IF;
        END;
        $$;
        SET request.jwt.claim.sub = '{LEARNER}';
        INSERT INTO public.tests (id, user_id, tipo, numero_preguntas, opposition_id)
        VALUES ('{TEST}', '{LEARNER}', 'tests_first_concepts', 1, '00000000-0000-4000-8000-000000000001');
    """
    psql(setup)
    load = "CREATE TEMP TABLE bundle (payload jsonb);\n\\copy bundle FROM 'bundle.csv' WITH (FORMAT csv)\n"
    with session("BEGIN;\n" + ASSIGN) as writer:
        expect_error(psql(load + APPLY, check=False), "55P03",
                     "release fails fast while a test assignment is in flight")
        writer.communicate("ROLLBACK;\n", timeout=10)

    def read_old(isolation):
        return f"""
            BEGIN ISOLATION LEVEL {isolation};
            DO $$
            BEGIN
              IF NOT EXISTS (SELECT FROM public.questions WHERE codigo = '{QUESTION}' AND activa) THEN
                RAISE EXCEPTION 'The reader did not see the original catalog';
              END IF;
            END;
            $$;
        """

    with session(read_old("READ COMMITTED")) as read_committed, session(
        read_old("REPEATABLE READ")
    ) as repeatable_read:
        result = json.loads(psql(load + APPLY).stdout)
        if result["versions"] != 829 or result["eli45_in_place"] != 51:
            raise RuntimeError(f"Unexpected clean cutover counts: {result}")
        print("PASS: clean release publishes 829 versions and all 51 ELI-45 edits")
        for reader, isolation in ((read_committed, "READ COMMITTED"), (repeatable_read, "REPEATABLE READ")):
            stdout, stderr = reader.communicate(ASSIGN + "\nCOMMIT;\n", timeout=10)
            expect_error(subprocess.CompletedProcess([], reader.returncode, stdout, stderr), "40001",
                         f"stale {isolation} reader cannot assign the newly edited ID")

    print(psql(
        "SELECT catalog_maintenance_private.auxiliar_v6_revert(fingerprint) "
        "FROM catalog_maintenance_private.auxiliar_v6_release;"
    ).stdout.strip())


if __name__ == "__main__":
    try:
        main()
    except subprocess.CalledProcessError as error:
        sys.exit(error.stderr)
