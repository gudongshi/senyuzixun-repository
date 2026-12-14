import { Check, Clock, RotateCcw, X } from 'lucide-react';
import { normalizeApprovalStatus, type ApprovalStatus } from './ApprovalBadge';

export type ApprovalNodeStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'returned'
  | 'skipped';

export interface ApprovalChainNode {
  id: string;
  name: string;
  status: ApprovalNodeStatus;
  actedAt?: string | null;
  rejectReason?: string | null;
}

/** 把数据库里的 JSONB / 字符串统一成数组 */
export function parseApprovalChain(value: unknown): ApprovalChainNode[] {
  let raw = value;

  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }

  if (!Array.isArray(raw)) return [];

  return raw
    .map((node, index) => {
      if (node === null || node === undefined) return null;

      if (typeof node === 'string' || typeof node === 'number') {
        return {
          id: String(node),
          name: '',
          status: 'pending' as ApprovalNodeStatus,
          actedAt: null,
          rejectReason: null,
        };
      }

      if (typeof node !== 'object') return null;

      const record = node as Record<string, unknown>;
      const id = String(
        record.id ?? record.userId ?? record.user_id ?? '',
      ).trim();
      if (!id) return null;

      const rawStatus = String(record.status ?? 'pending');
      const status: ApprovalNodeStatus =
        rawStatus === 'approved' ||
        rawStatus === 'rejected' ||
        rawStatus === 'returned' ||
        rawStatus === 'skipped'
          ? rawStatus
          : 'pending';

      return {
        id,
        name: String(record.name ?? record.approverName ?? '').trim(),
        status,
        actedAt: (record.actedAt ?? record.approvedAt ?? null) as string | null,
        rejectReason: (record.rejectReason ?? null) as string | null,
      };
    })
    .filter((node): node is ApprovalChainNode => Boolean(node));
}

export interface ApprovalProgress {
  total: number;
  approvedCount: number;
  currentIndex: number;
  current: ApprovalChainNode | null;
  rejectedIndex: number;
  returnedIndex: number;
  done: boolean;
}

export function getApprovalProgress(
  chainInput: unknown,
  approvalStatus?: string | null,
): ApprovalProgress {
  const chain = parseApprovalChain(chainInput);
  const status: ApprovalStatus = normalizeApprovalStatus(approvalStatus);

  const approvedCount = chain.filter((node) => node.status === 'approved').length;
  const rejectedIndex = chain.findIndex((node) => node.status === 'rejected');
  const returnedIndex = chain.findIndex((node) => node.status === 'returned');
  let currentIndex = chain.findIndex((node) => node.status === 'pending');

  if (status === 'approved') {
    currentIndex = -1;
  } else if (status === 'rejected' && rejectedIndex >= 0) {
    currentIndex = rejectedIndex;
  } else if (status === 'returned' && returnedIndex >= 0) {
    currentIndex = returnedIndex;
  }

  return {
    total: chain.length,
    approvedCount,
    currentIndex,
    current: currentIndex >= 0 ? chain[currentIndex] : null,
    rejectedIndex,
    returnedIndex,
    done:
      status === 'approved' ||
      (chain.length > 0 && approvedCount === chain.length),
  };
}

/** 列表里的一行小字：当前流转到哪一级 / 谁 */
export function approvalChainLevelText(
  chainInput: unknown,
  approvalStatus?: string | null,
): string {
  const chain = parseApprovalChain(chainInput);
  if (chain.length === 0) return '';

  const status: ApprovalStatus = normalizeApprovalStatus(approvalStatus);
  const progress = getApprovalProgress(chain, approvalStatus);

  if (status === 'rejected') {
    const index = progress.rejectedIndex >= 0 ? progress.rejectedIndex : progress.currentIndex;
    const node = chain[index];
    return `第 ${index + 1}/${chain.length} 级 · ${node?.name || '审批人'}驳回`;
  }

  if (status === 'returned') {
    const index =
      progress.returnedIndex >= 0
        ? progress.returnedIndex
        : progress.currentIndex;
    const node = chain[index];
    return `第 ${index + 1}/${chain.length} 级 · ${node?.name || '审批人'}退回修改`;
  }

  if (status === 'approved' || progress.done) {
    return `已完成 ${chain.length} 级审批`;
  }

  const index = progress.currentIndex;
  const node = chain[index];
  return `第 ${index + 1}/${chain.length} 级 · 待${node?.name || '审批人'}审批`;
}

const NODE_STYLES: Record<ApprovalNodeStatus, string> = {
  approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  rejected: 'bg-red-50 text-red-700 border-red-200',
  returned: 'bg-orange-50 text-orange-700 border-orange-300',
  pending: 'bg-amber-50 text-amber-700 border-amber-200',
  skipped: 'bg-slate-100 text-slate-500 border-slate-200',
};

const NODE_ICONS: Record<ApprovalNodeStatus, typeof Check> = {
  approved: Check,
  rejected: X,
  returned: RotateCcw,
  pending: Clock,
  skipped: Clock,
};

const DARK_NODE_STYLES: Record<ApprovalNodeStatus, string> = {
  approved: 'bg-emerald-900/30 text-emerald-300 border-emerald-500/40',
  rejected: 'bg-red-900/30 text-red-300 border-red-500/40',
  returned: 'bg-orange-900/30 text-orange-300 border-orange-500/40',
  pending: 'bg-amber-900/30 text-amber-300 border-amber-500/40',
  skipped: 'bg-slate-800 text-slate-400 border-slate-600',
};

/**
 * 审批链时间线：详情弹窗 / 我的周报通用。
 * 展示「第 N 级」、审批人、节点状态和驳回原因。
 */
export function ApprovalChainTimeline({
  chain: chainInput,
  approvalStatus,
  variant = 'light',
  className = '',
}: {
  chain: unknown;
  approvalStatus?: string | null;
  variant?: 'light' | 'dark';
  className?: string;
}) {
  const chain = parseApprovalChain(chainInput);
  if (chain.length === 0) return null;

  const progress = getApprovalProgress(chain, approvalStatus);
  const styles = variant === 'dark' ? DARK_NODE_STYLES : NODE_STYLES;
  const titleClass = variant === 'dark' ? 'text-slate-300' : 'text-slate-600';
  const subClass = variant === 'dark' ? 'text-slate-400' : 'text-slate-500';

  return (
    <div className={`space-y-2 ${className}`}>
      <div className="flex items-center justify-between">
        <p className={`text-xs font-semibold ${titleClass}`}>审批流程</p>
        <p className={`text-[11px] ${subClass}`}>
          {progress.approvedCount}/{chain.length} 级已通过
        </p>
      </div>
      <ol className="space-y-1.5">
        {chain.map((node, index) => {
          const Icon = NODE_ICONS[node.status];
          return (
            <li
              key={`${node.id}-${index}`}
              className={`flex items-start gap-2 rounded-lg border px-2.5 py-1.5 ${styles[node.status]}`}
            >
              <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-white/70 text-[10px] font-bold">
                {index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-medium">
                  {node.name || `审批人 #${node.id}`}
                  <span className="ml-1.5 opacity-70">第 {index + 1} 级</span>
                </p>
                {node.status === 'rejected' && node.rejectReason && (
                  <p className="mt-0.5 text-[11px] text-red-600">
                    驳回原因：{node.rejectReason}
                  </p>
                )}
                {node.status === 'returned' && node.rejectReason && (
                  <p className="mt-0.5 text-[11px] text-orange-600">
                    退回原因：{node.rejectReason}
                  </p>
                )}
              </div>
              <Icon className="mt-0.5 size-3.5 shrink-0" />
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export default ApprovalChainTimeline;
