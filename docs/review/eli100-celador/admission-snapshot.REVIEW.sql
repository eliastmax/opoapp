-- ELI-100. Review only: run before and after the separately approved change.
-- Compare private aggregate snapshots within a controlled window. Concurrent
-- legitimate activity can change totals; this report cannot prove identity or access.
BEGIN READ ONLY;
SET LOCAL statement_timeout = '3000ms';

WITH expected(code) AS (
  VALUES ('auxiliar-administrativo-sms'), ('celador-sms')
), other_catalogs AS (
  SELECT count(*)::integer AS other_published
  FROM public.oppositions AS o
  WHERE o.published AND NOT EXISTS (SELECT 1 FROM expected AS e WHERE e.code = o.code)
)
SELECT e.code,
       o.id IS NOT NULL AS catalog_exists,
       o.published,
       (to_jsonb(o)->>'enrollment_open')::boolean AS enrollment_open,
       CASE WHEN o.id IS NOT NULL THEN
         (SELECT count(*)::integer FROM public.user_oppositions AS u WHERE u.opposition_id = o.id)
       END AS enrollments,
       CASE WHEN o.id IS NOT NULL THEN
         (SELECT count(*)::integer FROM public.profiles AS p WHERE p.active_opposition_id = o.id)
       END AS active_profiles,
       c.other_published
FROM expected AS e
CROSS JOIN other_catalogs AS c
LEFT JOIN public.oppositions AS o ON o.code = e.code
ORDER BY e.code;

ROLLBACK;
