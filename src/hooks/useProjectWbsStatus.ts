import { useEffect, useState } from 'react';

/**
 * 判断项目是否已配置 WBS 节点。
 * 用于项目详情 / 周报表单展示“WBS 进度汇总已启用”的提示。
 */
export function useProjectWbsStatus(projectId?: number | null) {
  const [wbsEnabled, setWbsEnabled] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!projectId) {
      setWbsEnabled(false);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    fetch(`/api/projects/${projectId}/wbs`)
      .then(async (resp) => {
        const result = await resp.json().catch(() => ({}));
        if (cancelled) return;
        setWbsEnabled(
          resp.ok &&
            result.success === true &&
            Array.isArray(result.data) &&
            result.data.length > 0,
        );
      })
      .catch(() => {
        if (!cancelled) setWbsEnabled(false);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [projectId]);

  return { wbsEnabled, loading, setWbsEnabled };
}
