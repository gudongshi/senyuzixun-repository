import { useState } from 'react';
import { Newspaper, Briefcase, Globe } from 'lucide-react';
import SiteContentManager from '../SiteContentManager';
import SiteCMSManager from '../site/SiteCMSManager';

// ============================================================
// 官网管理总入口 — 新闻管理 / 案例管理 / 全站管理 三个平级 Tab
// v20.31.4：两层 Tab 整合为三个平级 Tab，嵌入页面渲染（非模态）
// ============================================================

const HUB_TABS = [
  { key: 'news'  as const, label: '📰 新闻管理', icon: Newspaper },
  { key: 'cases' as const, label: '🏗️ 案例管理', icon: Briefcase },
  { key: 'cms'   as const, label: '⚙️ 全站管理', icon: Globe },
];

type HubTab = typeof HUB_TABS[number]['key'];

export default function SiteHubManager() {
  const [tab, setTab] = useState<HubTab>('news');

  return (
    <div className="flex flex-col h-full">
      {/* 页头 */}
      <div className="flex items-center gap-3 px-6 py-3 border-b border-slate-200 bg-white shrink-0">
        <div className="size-9 rounded-xl bg-slate-100 flex items-center justify-center">
          <Globe className="size-5 text-slate-800" />
        </div>
        <div>
          <h2 className="text-base font-bold text-slate-800">🌐 官网管理</h2>
          <p className="text-xs text-slate-500">管理官网内容、全站文案及资质信息</p>
        </div>
      </div>

      {/* Tab 栏 */}
      <div className="flex border-b border-slate-200 px-6 bg-white shrink-0">
        {HUB_TABS.map(t => (
          <button
            key={t.key}
            data-testid={`site-hub-tab-${t.key}`}
            onClick={() => setTab(t.key)}
            className={`flex items-center gap-2 px-4 py-3 text-sm font-medium transition-colors border-b-2 -mb-[1px] ${
              tab === t.key
                ? 'border-slate-800 text-slate-800'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            <t.icon size={16} />
            {t.label}
          </button>
        ))}
      </div>

      {/* 内容区 */}
      <div className="flex-1 overflow-y-auto">
        {/* v20.31.4：key={tab} 强制重挂载，切换顶层 Tab 时重置弹窗/搜索等内部状态 */}
        {tab === 'news' && (
          <div className="p-4">
            <SiteContentManager
              key="news"
              open={true}
              onClose={() => {}}
              embedded
              embeddedTab="news"
            />
          </div>
        )}
        {tab === 'cases' && (
          <div className="p-4">
            <SiteContentManager
              key="cases"
              open={true}
              onClose={() => {}}
              embedded
              embeddedTab="cases"
            />
          </div>
        )}
        {tab === 'cms' && (
          <div className="p-4">
            <SiteCMSManager
              open={true}
              onClose={() => {}}
              embedded
            />
          </div>
        )}
      </div>
    </div>
  );
}