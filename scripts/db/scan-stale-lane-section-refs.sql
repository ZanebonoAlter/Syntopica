-- 只读盘点：历史留痕里的失效小节引用仍应保留，尤其不能改写已被后续留痕取代的行。
WITH anchor_ids AS (
    SELECT trail.id AS override_id, trail.topic_id,
           CASE WHEN json_typeof(node.value) = 'number'
                     AND pg_input_is_valid(node.value::text, 'bigint')
                THEN node.value::text::bigint END AS section_id
    FROM topic_anchor_overrides AS trail
    CROSS JOIN LATERAL json_array_elements(
        CASE WHEN trail.input_summary IS JSON ARRAY THEN trail.input_summary::json ELSE '[]'::json END
    ) AS node(value)
)
SELECT override_id, topic_id, array_agg(DISTINCT section_id ORDER BY section_id) AS dropped_section_ids
FROM anchor_ids AS anchor
WHERE section_id > 0
  AND NOT EXISTS (SELECT 1 FROM daily_report_sections AS section WHERE section.id = anchor.section_id)
GROUP BY override_id, topic_id
ORDER BY override_id;

SELECT trail.id AS override_id, trail.section_id
FROM section_assignment_overrides AS trail
WHERE NOT EXISTS (SELECT 1 FROM daily_report_sections AS section WHERE section.id = trail.section_id)
ORDER BY override_id;
