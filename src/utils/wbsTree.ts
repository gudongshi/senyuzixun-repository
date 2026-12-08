export interface WbsNode {
  id: number;
  project_id: number;
  parent_id: number | null;
  organization?: string;
  level: number;
  node_code?: string | null;
  node_name: string;
  sort_order: number;
  planned_weight: number;
  actual_progress: number;
  status: string;
  planned_start_date?: string | null;
  planned_end_date?: string | null;
  actual_start_date?: string | null;
  actual_end_date?: string | null;
  remark?: string | null;
  is_leaf?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface WbsTreeNode extends WbsNode {
  children: WbsTreeNode[];
}

/**
 * 将后端返回的扁平 WBS 数组构造成树。
 *
 * 规则：
 * - parent_id 为 null / 找不到父节点的节点作为根节点。
 * - 同级节点按 sort_order、id 升序排列。
 * - 不修改后端原始数组。
 */
export function buildTree(nodes: WbsNode[]): WbsTreeNode[] {
  const map = new Map<number, WbsTreeNode>();
  const roots: WbsTreeNode[] = [];

  for (const node of nodes) {
    map.set(node.id, { ...node, children: [] });
  }

  for (const node of nodes) {
    const current = map.get(node.id);
    if (!current) continue;

    const parent =
      node.parent_id !== null && node.parent_id !== undefined
        ? map.get(node.parent_id)
        : undefined;

    if (parent) {
      parent.children.push(current);
    } else {
      roots.push(current);
    }
  }

  const sortTree = (list: WbsTreeNode[]) => {
    list.sort(
      (a, b) =>
        Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0) ||
        Number(a.id) - Number(b.id),
    );
    list.forEach((item) => sortTree(item.children));
  };

  sortTree(roots);
  return roots;
}

export function countTreeNodes(tree: WbsTreeNode[]): number {
  return tree.reduce(
    (sum, node) => sum + 1 + countTreeNodes(node.children),
    0,
  );
}
