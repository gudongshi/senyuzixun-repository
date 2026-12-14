export type ApprovalStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'returned';

const LABELS: Record<ApprovalStatus, string> = {
  pending: '待审批',
  approved: '已通过',
  rejected: '已驳回',
  returned: '已退回',
};

const LIGHT_STYLES: Record<ApprovalStatus, string> = {
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  rejected: 'bg-red-50 text-red-700 border-red-200',
  returned: 'bg-orange-50 text-orange-700 border-orange-300',
};

const DARK_STYLES: Record<ApprovalStatus, string> = {
  pending: 'bg-amber-900/30 text-amber-300 border-amber-500/40',
  approved: 'bg-emerald-900/30 text-emerald-300 border-emerald-500/40',
  rejected: 'bg-red-900/30 text-red-300 border-red-500/40',
  returned: 'bg-orange-900/30 text-orange-300 border-orange-500/40',
};

export function normalizeApprovalStatus(
  status?: string | null,
): ApprovalStatus {
  if (
    status === 'pending' ||
    status === 'rejected' ||
    status === 'returned'
  ) {
    return status;
  }
  // 历史数据没有审批字段时，按“已通过”处理
  return 'approved';
}

export function approvalStatusLabel(status?: string | null): string {
  return LABELS[normalizeApprovalStatus(status)];
}

export default function ApprovalBadge({
  status,
  variant = 'light',
  className = '',
}: {
  status?: string | null;
  variant?: 'light' | 'dark';
  className?: string;
}) {
  const normalized = normalizeApprovalStatus(status);
  const styles = variant === 'dark' ? DARK_STYLES : LIGHT_STYLES;

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded border text-xs font-medium whitespace-nowrap ${styles[normalized]} ${className}`}
    >
      {LABELS[normalized]}
    </span>
  );
}
