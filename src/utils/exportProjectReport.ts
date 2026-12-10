/**
 * 项目进度执行报告（Word）导出工具 —— v20.8.0
 *
 * 纯前端生成 .docx：
 *   1. 拉取项目基本信息 / WBS 节点 / 周报历史
 *   2. 用 docx 组装「基本信息 + WBS 执行现状 + 风险与应对」
 *   3. file-saver 触发浏览器下载
 *
 * 约束：
 * - 无 WBS 节点时抛出「暂无 WBS 数据，无法导出详细报告」，由调用方 toast 提示。
 * - 所有数据在内存中生成，不写服务器临时文件。
 */
import { saveAs } from 'file-saver';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';
import { buildTree, type WbsNode, type WbsTreeNode } from './wbsTree';

const FONT = 'Microsoft YaHei';
const BRAND_COLOR = '1E3A8A';
const MUTED_COLOR = '64748B';
const STRIPE_FILL = 'F8FAFC';

const TABLE_BORDERS = {
  top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
  insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
};

export interface ExportProjectReportOptions {
  projectId: number;
  /** 接口暂未返回项目名时的兜底名称（可选） */
  fallbackProjectName?: string;
}

interface WeeklyReportLike {
  reportDate?: string | null;
  reportType?: string | null;
  currentProgress?: number | null;
  weeklySummary?: string | null;
  issuesEncountered?: string | null;
  nextWeekPlan?: string | null;
  riskSelfAssessment?: string | null;
}

interface AiAnalysisLike {
  riskLevel?: string | null;
  riskScore?: number | null;
  analysisSummary?: string | null;
  riskAlerts?: string[] | null;
  suggestions?: string[] | null;
}

interface FetchOutcome {
  ok: boolean;
  status: number;
  data: any;
}

// ============================================================
// 通用格式化
// ============================================================

function normalizeText(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value).trim();
  if (!text || text === 'null' || text === 'undefined') return '';
  return text;
}

function formatDate(value?: string | null): string {
  const text = normalizeText(value);
  if (!text) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : text;
}

function todayString(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function formatMoney(value: unknown): string {
  if (value === null || value === undefined || String(value).trim() === '') return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return `¥${num.toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatProgress(value: unknown): string {
  if (value === null || value === undefined || String(value).trim() === '') return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  const rounded = Math.round(num * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`;
}

function formatWeight(value: unknown): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return Number.isInteger(num) ? String(num) : num.toFixed(2);
}

function sanitizeFileName(name: string): string {
  const cleaned = name.replace(/[\\/:*?"<>|\r\n]/g, '_').trim();
  return cleaned || '项目';
}

// ============================================================
// docx 基础元素
// ============================================================

function run(
  text: string,
  options: { bold?: boolean; color?: string; size?: number } = {},
): TextRun {
  return new TextRun({
    text,
    font: FONT,
    bold: options.bold,
    color: options.color,
    size: options.size ?? 21, // 10.5pt
  });
}

function bodyParagraph(
  text: string,
  options: {
    bold?: boolean;
    color?: string;
    indent?: number;
    spacingAfter?: number;
  } = {},
): Paragraph {
  return new Paragraph({
    spacing: { before: 40, after: options.spacingAfter ?? 80 },
    indent: options.indent ? { left: options.indent } : undefined,
    children: [run(text, { bold: options.bold, color: options.color })],
  });
}

function bulletParagraph(
  text: string,
  options: { boldPrefix?: string } = {},
): Paragraph {
  return new Paragraph({
    bullet: { level: 0 },
    spacing: { before: 20, after: 60 },
    children: [
      ...(options.boldPrefix
        ? [run(options.boldPrefix, { bold: true, color: BRAND_COLOR })]
        : []),
      run(text),
    ],
  });
}

function sectionHeading(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 320, after: 140 },
    children: [run(text, { bold: true, size: 26, color: BRAND_COLOR })],
  });
}

function cellParagraph(
  text: string,
  options: {
    bold?: boolean;
    color?: string;
    indent?: number;
    alignment?: (typeof AlignmentType)[keyof typeof AlignmentType];
  } = {},
): Paragraph {
  return new Paragraph({
    alignment: options.alignment,
    spacing: { before: 30, after: 30 },
    indent: options.indent ? { left: options.indent } : undefined,
    children: [run(text, { bold: options.bold, color: options.color })],
  });
}

function headerCell(text: string, widthPercent: number): TableCell {
  return new TableCell({
    width: { size: widthPercent, type: WidthType.PERCENTAGE },
    shading: { fill: BRAND_COLOR, type: ShadingType.CLEAR, color: 'auto' },
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: [
      cellParagraph(text, {
        bold: true,
        color: 'FFFFFF',
        alignment: AlignmentType.CENTER,
      }),
    ],
  });
}

function infoTable(rows: Array<[string, string]>): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    columnWidths: [2400, 7000],
    borders: TABLE_BORDERS,
    rows: rows.map(
      ([label, value], index) =>
        new TableRow({
          children: [
            new TableCell({
              width: { size: 24, type: WidthType.PERCENTAGE },
              shading: { fill: STRIPE_FILL, type: ShadingType.CLEAR, color: 'auto' },
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 50, bottom: 50, left: 100, right: 100 },
              children: [cellParagraph(label, { bold: true, color: '334155' })],
            }),
            new TableCell({
              width: { size: 76, type: WidthType.PERCENTAGE },
              shading:
                index % 2 === 0
                  ? { fill: 'FFFFFF', type: ShadingType.CLEAR, color: 'auto' }
                  : { fill: STRIPE_FILL, type: ShadingType.CLEAR, color: 'auto' },
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 50, bottom: 50, left: 100, right: 100 },
              children: [cellParagraph(value || '—', { color: '0F172A' })],
            }),
          ],
        }),
    ),
  });
}

// ============================================================
// WBS 树 → 表格行
// ============================================================

interface FlatWbsNode {
  node: WbsTreeNode;
  depth: number;
}

function flattenWbsTree(tree: WbsTreeNode[]): FlatWbsNode[] {
  const result: FlatWbsNode[] = [];

  const walk = (nodes: WbsTreeNode[], depth: number) => {
    for (const node of nodes) {
      result.push({ node, depth });
      if (node.children.length > 0) walk(node.children, depth + 1);
    }
  };

  walk(tree, 0);
  return result;
}

function wbsTable(nodes: WbsNode[]): Table {
  const flat = flattenWbsTree(buildTree(nodes));

  const rows = flat.map(({ node, depth }, index) => {
    const isParent = node.children.length > 0;
    const fill = index % 2 === 0 ? 'FFFFFF' : STRIPE_FILL;

    const cell = (
      text: string,
      widthPercent: number,
      options: {
        bold?: boolean;
        color?: string;
        indent?: number;
        alignment?: (typeof AlignmentType)[keyof typeof AlignmentType];
      } = {},
    ) =>
      new TableCell({
        width: { size: widthPercent, type: WidthType.PERCENTAGE },
        shading: { fill, type: ShadingType.CLEAR, color: 'auto' },
        verticalAlign: VerticalAlign.CENTER,
        margins: { top: 40, bottom: 40, left: 80, right: 80 },
        children: [cellParagraph(text, options)],
      });

    const plannedRange =
      node.planned_start_date || node.planned_end_date
        ? `${formatDate(node.planned_start_date)} ~ ${formatDate(node.planned_end_date)}`
        : '—';

    return new TableRow({
      children: [
        cell(`${depth > 0 ? '　'.repeat(depth) : ''}${node.node_name || `节点 ${node.id}`}`, 42, {
          bold: isParent,
          color: '0F172A',
        }),
        cell(formatWeight(node.planned_weight), 10, {
          alignment: AlignmentType.CENTER,
          color: '475569',
        }),
        cell(formatProgress(node.actual_progress), 12, {
          alignment: AlignmentType.CENTER,
          bold: true,
          color: Number(node.actual_progress) >= 100 ? '047857' : '1D4ED8',
        }),
        cell(node.status || '未开始', 14, {
          alignment: AlignmentType.CENTER,
          color: '475569',
        }),
        cell(plannedRange, 22, {
          alignment: AlignmentType.CENTER,
          color: MUTED_COLOR,
        }),
      ],
    });
  });

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: TABLE_BORDERS,
    rows: [
      new TableRow({
        tableHeader: true,
        children: [
          headerCell('节点名称', 42),
          headerCell('权重', 10),
          headerCell('进度', 12),
          headerCell('状态', 14),
          headerCell('计划周期', 22),
        ],
      }),
      ...rows,
    ],
  });
}

// ============================================================
// 文档组装
// ============================================================

function parseAiAnalysis(value: unknown): AiAnalysisLike | null {
  if (!value) return null;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as AiAnalysisLike;
    } catch {
      return null;
    }
  }
  if (typeof value === 'object') return value as AiAnalysisLike;
  return null;
}

function buildDocument(params: {
  projectName: string;
  detail: any;
  wbsNodes: WbsNode[];
  latestReport: WeeklyReportLike | null;
}): Document {
  const { projectName, detail, wbsNodes, latestReport } = params;
  const ai = parseAiAnalysis(detail?.aiAnalysisResult);

  const planPeriod =
    detail?.plannedStartDate || detail?.plannedEndDate
      ? `${formatDate(detail?.plannedStartDate)} ~ ${formatDate(detail?.plannedEndDate)}`
      : '—';

  const basicRows: Array<[string, string]> = [
    ['项目名称', projectName],
    ['合同编号', normalizeText(detail?.contractNumber) || '—'],
    ['项目负责人', normalizeText(detail?.projectLeader) || '—'],
    ['合同金额', formatMoney(detail?.contractAmount)],
    ['项目状态', normalizeText(detail?.projectStatus) || '—'],
    ['当前进度', formatProgress(detail?.currentProgress)],
    ['所属部门', normalizeText(detail?.department) || '—'],
    ['客户名称', normalizeText(detail?.clientName) || '—'],
    ['计划周期', planPeriod],
    ['最近周报日期', formatDate(detail?.lastWeeklyReportAt)],
  ];

  const children: Array<Paragraph | Table> = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 80 },
      children: [
        run(`《${projectName}进度执行报告》`, { bold: true, size: 36, color: BRAND_COLOR }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 240 },
      children: [
        run(`生成日期：${todayString()}`, { size: 18, color: MUTED_COLOR }),
      ],
    }),

    sectionHeading('一、 项目基本信息'),
    infoTable(basicRows),

    sectionHeading('二、 WBS 执行现状'),
    bodyParagraph(
      `共 ${flattenWbsTree(buildTree(wbsNodes)).length} 个节点；父节点进度由子节点自动汇总。`,
      { color: MUTED_COLOR, spacingAfter: 120 },
    ),
    wbsTable(wbsNodes),

    sectionHeading('三、 风险与应对'),
  ];

  const reportDate = formatDate(latestReport?.reportDate);
  const reportType = latestReport?.reportType === 'monthly' ? '月报' : '周报';

  if (latestReport) {
    children.push(
      bodyParagraph(
        `最近一次${reportType}：${reportDate}　当前进度：${formatProgress(
          latestReport.currentProgress,
        )}　风险自评：${normalizeText(latestReport.riskSelfAssessment) || '未填写'}`,
        { bold: true, spacingAfter: 100 },
      ),
    );

    if (normalizeText(latestReport.weeklySummary)) {
      children.push(bulletParagraph(normalizeText(latestReport.weeklySummary), {
        boldPrefix: '工作摘要：',
      }));
    }
    if (normalizeText(latestReport.issuesEncountered)) {
      children.push(bulletParagraph(normalizeText(latestReport.issuesEncountered), {
        boldPrefix: '遇到的问题：',
      }));
    }
    if (normalizeText(latestReport.nextWeekPlan)) {
      children.push(bulletParagraph(normalizeText(latestReport.nextWeekPlan), {
        boldPrefix: '应对 / 下一步计划：',
      }));
    }
  }

  let hasAiContent = false;

  if (ai) {
    if (normalizeText(ai.riskLevel) || Number.isFinite(Number(ai.riskScore))) {
      hasAiContent = true;
      const level = normalizeText(ai.riskLevel) || '未评级';
      const score = Number.isFinite(Number(ai.riskScore))
        ? `（风险评分 ${Number(ai.riskScore)} / 100）`
        : '';
      children.push(
        bodyParagraph(`AI 风险评级：${level}${score}`, {
          bold: true,
          color: 'B91C1C',
          spacingAfter: 80,
        }),
      );
    }
    if (normalizeText(ai.analysisSummary)) {
      hasAiContent = true;
      children.push(
        bulletParagraph(normalizeText(ai.analysisSummary), {
          boldPrefix: 'AI 分析摘要：',
        }),
      );
    }
    const alerts = (Array.isArray(ai.riskAlerts) ? ai.riskAlerts : [])
      .map((alert) => normalizeText(alert))
      .filter(Boolean);
    if (alerts.length > 0) {
      hasAiContent = true;
      children.push(bodyParagraph('AI 风险预警：', { bold: true, spacingAfter: 40 }));
      alerts.forEach((alert) => children.push(bulletParagraph(alert)));
    }
    const suggestions = (Array.isArray(ai.suggestions) ? ai.suggestions : [])
      .map((item) => normalizeText(item))
      .filter(Boolean);
    if (suggestions.length > 0) {
      hasAiContent = true;
      children.push(bodyParagraph('AI 应对建议：', { bold: true, spacingAfter: 40 }));
      suggestions.forEach((item) => children.push(bulletParagraph(item)));
    }
  }

  if (!latestReport && !hasAiContent) {
    children.push(bodyParagraph('暂无风险记录（未提交周报且未生成 AI 分析）。', {
      color: MUTED_COLOR,
    }));
  }

  children.push(
    new Paragraph({
      spacing: { before: 400 },
      alignment: AlignmentType.RIGHT,
      children: [run('本报告由森宇工作台自动生成', { size: 18, color: MUTED_COLOR })],
    }),
  );

  return new Document({
    creator: '森宇工作台',
    title: `${projectName}进度执行报告`,
    description: '项目进度执行报告（WBS + 周报 + AI 风险）',
    sections: [
      {
        properties: {
          page: {
            margin: { top: 1100, right: 1000, bottom: 1100, left: 1000 },
          },
        },
        children,
      },
    ],
  });
}

// ============================================================
// 数据拉取 + 导出入口
// ============================================================

async function fetchJson(url: string): Promise<FetchOutcome> {
  const resp = await fetch(url);
  const data = await resp.json().catch(() => ({}));
  return { ok: resp.ok, status: resp.status, data };
}

function sortReportsDesc(reports: WeeklyReportLike[]): WeeklyReportLike[] {
  return [...reports].sort((a, b) => {
    const dateDiff = String(b.reportDate || '').localeCompare(String(a.reportDate || ''));
    return dateDiff;
  });
}

/**
 * 导出项目进度执行报告。
 *
 * @throws 当项目基础信息拉取失败、或项目没有 WBS 节点时抛出带中文提示的 Error。
 */
export async function exportProjectReport(
  options: ExportProjectReportOptions,
): Promise<void> {
  const { projectId, fallbackProjectName } = options;

  const [detailOutcome, wbsOutcome, reportOutcome] = await Promise.all([
    fetchJson(`/api/projects/${projectId}`),
    fetchJson(`/api/projects/${projectId}/wbs`),
    fetchJson(`/api/projects/${projectId}/weekly-reports`).catch(() => null),
  ]);

  if (!detailOutcome.ok || !detailOutcome.data?.success) {
    throw new Error(
      detailOutcome.data?.error || '获取项目基础信息失败，无法导出报告',
    );
  }

  const detail = detailOutcome.data.data || {};
  const projectName =
    normalizeText(detail.projectName) ||
    normalizeText(fallbackProjectName) ||
    `项目${projectId}`;

  const wbsNodes: WbsNode[] =
    wbsOutcome.ok &&
    wbsOutcome.data?.success &&
    Array.isArray(wbsOutcome.data.data)
      ? wbsOutcome.data.data
      : [];

  if (wbsNodes.length === 0) {
    throw new Error('暂无 WBS 数据，无法导出详细报告');
  }

  const reports: WeeklyReportLike[] =
    reportOutcome?.ok &&
    reportOutcome.data?.success &&
    Array.isArray(reportOutcome.data.data)
      ? (reportOutcome.data.data as WeeklyReportLike[])
      : [];
  const latestReport = sortReportsDesc(reports)[0] ?? null;

  const doc = buildDocument({ projectName, detail, wbsNodes, latestReport });
  const blob = await Packer.toBlob(doc);
  saveAs(blob, `${sanitizeFileName(projectName)}_进度报告_${todayString()}.docx`);
}
