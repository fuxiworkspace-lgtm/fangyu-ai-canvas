-- 可重复执行。仅处理 FZ 的系统渠道，匹配实际上游型号。
WITH candidates AS (
    SELECT m.id, m.icon, lower(trim(coalesce(nullif(trim(m.provider_model_key), ''), m.model_key))) AS upstream_id
    FROM channel_models m
    JOIN model_channels c ON c.id = m.channel_id
    JOIN channel_websites w ON w.id = c.website_id
    WHERE m.deleted_at IS NULL AND c.deleted_at IS NULL AND w.deleted_at IS NULL
      AND c.scope = 'system' AND w.scope = 'system'
      AND rtrim(lower(w.base_url), '/') IN ('https://openai.fit/v1', 'https://a6api.cc/v1')
      AND (coalesce(trim(m.icon), '') = ''
           OR (rtrim(lower(w.base_url), '/') = 'https://a6api.cc/v1'
               AND m.model_key = 'grok-imagine-image' AND m.provider_model_key = m.model_key AND m.icon = 'OpenAI'))
), matched AS (
    SELECT id, icon, CASE
        WHEN upstream_id LIKE 'seedance%' OR upstream_id LIKE 'doubao-seedance%' OR upstream_id LIKE 'seedream%' THEN 'Doubao'
        WHEN upstream_id LIKE 'kling-%' THEN 'Kling'
        WHEN upstream_id LIKE 'wan-%' OR upstream_id LIKE 'wan3.%' THEN 'Alibaba'
        WHEN upstream_id LIKE 'minimax%' THEN 'Minimax'
        WHEN upstream_id LIKE 'gemini-%' THEN 'Gemini'
        WHEN upstream_id LIKE 'gpt-%' THEN 'OpenAI'
        WHEN upstream_id LIKE 'codex-%' THEN 'Codex'
        WHEN upstream_id LIKE 'midjourney-%' OR substr(upstream_id, 1, 3) = 'mj_' THEN 'Midjourney'
        WHEN upstream_id LIKE 'pixverse-%' THEN 'PixVerse'
        WHEN upstream_id LIKE 'vidu-%' THEN 'Vidu'
        WHEN upstream_id LIKE 'suno-%' THEN 'Suno'
        WHEN upstream_id LIKE 'claude-%' THEN 'Claude'
        WHEN upstream_id LIKE 'grok-%' THEN 'Grok'
        WHEN upstream_id LIKE 'deepseek-%' THEN 'DeepSeek'
        WHEN upstream_id LIKE 'magi-%' THEN 'FzMagi'
        WHEN upstream_id LIKE 'muse-%' THEN 'FzMuse'
        WHEN upstream_id LIKE 'enhance-video-%' THEN 'FzVideoEnhance'
        WHEN upstream_id = 'happywan' THEN 'FzHappyWan'
    END AS logo
    FROM candidates
)
UPDATE channel_models SET icon = matched.logo, updated_at = CURRENT_TIMESTAMP
FROM matched
WHERE channel_models.id = matched.id AND matched.logo IS NOT NULL
  AND coalesce(channel_models.icon, '') = coalesce(matched.icon, '');
