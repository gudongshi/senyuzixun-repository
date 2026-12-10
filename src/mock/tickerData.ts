export type TickerType = 'risk' | 'notice' | 'news';

export interface TickerItem {
  id: string;
  type: TickerType;
  label: string;
  text: string;
  time: string;
  level?: 'high' | 'medium';
  /** v20.8.1：关联业务实体，存在时跑马灯可点击下钻 */
  entityType?: 'task' | 'project';
  entityId?: number;
}

/**
 * 底部综合滚动播报 Mock 数据
 * 顺序按需求：1 条红色风险预警 -> 1 条工作台公告 -> 1 条森宇官网新闻
 */
export const TICKER_ITEMS: TickerItem[] = [
  {
    id: 'risk-001',
    type: 'risk',
    label: '实时风险预警',
    text: '天津博苑高性能制卡材料项目进度滞后 18%，请项目负责人 24 小时内反馈纠偏计划。',
    time: '08:42',
    level: 'high',
  },
  {
    id: 'notice-001',
    type: 'notice',
    label: '工作台公告',
    text: '关于 2026 年财务核算的通知：请各部门于 12 月 20 日前完成费用归集、发票补录与凭证归档。',
    time: '09:10',
  },
  {
    id: 'news-001',
    type: 'news',
    label: '森宇官网新闻',
    text: '集团中标天津滨海高新区 2026 年度全过程工程咨询项目，合同额 1,200 万元。',
    time: '10:05',
  },
  {
    id: 'risk-002',
    type: 'risk',
    label: '实时风险预警',
    text: '3 个项目回款率低于 50%，资金盘压力上升，请经营部门重点关注。',
    time: '10:28',
    level: 'medium',
  },
  {
    id: 'notice-002',
    type: 'notice',
    label: '工作台公告',
    text: '2026 年度项目档案归档检查将于下周启动，请各项目负责人提前完成资料自查。',
    time: '11:02',
  },
  {
    id: 'news-002',
    type: 'news',
    label: '森宇官网新闻',
    text: '森宇集团获评天津市工程咨询行业信用评价 AAA 级，连续三年保持行业前列。',
    time: '11:36',
  },
];
