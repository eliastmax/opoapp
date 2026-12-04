-- Review only. Run as an authorized operator against an isolated database
-- with the reviewed schema and the explicitly approved sample already loaded.
-- A missing view is an unavailable check, not zero coverage.
-- This report never returns question text, IDs, fingerprints, or user data.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '3000ms';

WITH eligible AS (
  SELECT topic_id, count(DISTINCT stem)::integer AS distinct_questions
  FROM eli24_guest_private.eligible
  GROUP BY topic_id
)
SELECT topic.numero AS topic_number,
       coalesce(eligible.distinct_questions, 0) AS eligible_distinct,
       coalesce(eligible.distinct_questions, 0) >= 10 AS can_start
FROM public.topics AS topic
JOIN public.oppositions AS opposition
  ON opposition.id = topic.opposition_id
 AND opposition.id = '00000000-0000-4000-8000-000000000001'::uuid
 AND opposition.code = 'auxiliar-administrativo-sms'
 AND opposition.published
LEFT JOIN eligible ON eligible.topic_id = topic.id
ORDER BY topic.numero, topic.id;

ROLLBACK;
