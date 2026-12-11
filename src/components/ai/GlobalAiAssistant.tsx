import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Bot, Loader2, Send, Users, X } from 'lucide-react';
import {
  useAppNavigation,
  type AiPendingAction,
} from '../../contexts/AppNavigationContext';
import type { PageKey } from '../layout/Sidebar';

// ============================================================
// 全局 AI 助手事件（供 ProjectManager 等页面联动）
// ============================================================
export const AI_ASSISTANT_OPEN_EVENT = 'senyu:ai-assistant-open';
export const AI_ASSISTANT_SUPPRESS_EVENT = 'senyu:ai-assistant-suppress';

/** 打开全局 AI 聊天面板（例如工作台“AI 智能助理”卡片） */
export function openGlobalAiAssistant() {
  window.dispatchEvent(new Event(AI_ASSISTANT_OPEN_EVENT));
}

/** 临时隐藏/恢复右下角 AI 悬浮球（例如全屏周报弹窗打开时） */
export function suppressGlobalAiAssistant(hidden: boolean) {
  window.dispatchEvent(
    new CustomEvent<boolean>(AI_ASSISTANT_SUPPRESS_EVENT, { detail: hidden }),
  );
}

// ============================================================
// NAVIGATE 路由白名单（与后端 Prompt 保持一致）
// ============================================================
const NAVIGATE_PAGE_MAP: Record<string, { page: PageKey; label: string }> = {
  // 工作台首页
  home: { page: 'home', label: '工作台首页' },
  dashboard: { page: 'home', label: '工作台首页' },
  workspace: { page: 'home', label: '工作台首页' },
  工作台: { page: 'home', label: '工作台首页' },
  工作台首页: { page: 'home', label: '工作台首页' },

  // 周报审批（v20.12.1）
  reportapproval: { page: 'reportApproval', label: '周报审批' },
  pendingapproval: { page: 'reportApproval', label: '周报审批' },
  周报审批: { page: 'reportApproval', label: '周报审批' },
  待办审批: { page: 'reportApproval', label: '周报审批' },

  // 人员资质
  qualifications: { page: 'qualifications', label: '人员资质' },
  qualification: { page: 'qualifications', label: '人员资质' },
  personnel: { page: 'qualifications', label: '人员资质' },
  人员资质: { page: 'qualifications', label: '人员资质' },

  // 官网管理
  sitehub: { page: 'siteHub', label: '官网管理' },
  website: { page: 'siteHub', label: '官网管理' },
  site: { page: 'siteHub', label: '官网管理' },
  官网管理: { page: 'siteHub', label: '官网管理' },

  // 打印分摊（print / printdist 均指向真实 PageKey: print）
  print: { page: 'print', label: '打印分摊' },
  printdist: { page: 'print', label: '打印分摊' },
  printdistribution: { page: 'print', label: '打印分摊' },
  printing: { page: 'print', label: '打印分摊' },
  打印分摊: { page: 'print', label: '打印分摊' },

  // 企业知识库
  knowledge: { page: 'knowledgeBase', label: '企业知识库' },
  knowledgebase: { page: 'knowledgeBase', label: '企业知识库' },
  enterpriseknowledge: { page: 'knowledgeBase', label: '企业知识库' },
  kb: { page: 'knowledgeBase', label: '企业知识库' },
  企业知识库: { page: 'knowledgeBase', label: '企业知识库' },

  // 个人知识库
  myfiles: { page: 'myFiles', label: '个人知识库' },
  personalfiles: { page: 'myFiles', label: '个人知识库' },
  personalknowledge: { page: 'myFiles', label: '个人知识库' },
  personalknowledgebase: { page: 'myFiles', label: '个人知识库' },
  个人知识库: { page: 'myFiles', label: '个人知识库' },

  // OA 审批（approval / oa 均指向真实 PageKey: oaApproval）
  oa: { page: 'oaApproval', label: 'OA 审批' },
  oaapproval: { page: 'oaApproval', label: 'OA 审批' },
  approval: { page: 'oaApproval', label: 'OA 审批' },
  审批: { page: 'oaApproval', label: 'OA 审批' },
  oa审批: { page: 'oaApproval', label: 'OA 审批' },

  // 发票提取器
  invoice: { page: 'invoiceExtractor', label: '发票提取器' },
  invoiceextractor: { page: 'invoiceExtractor', label: '发票提取器' },
  发票提取器: { page: 'invoiceExtractor', label: '发票提取器' },

  // 合同提取
  contractextractor: { page: 'contractExtractor', label: '合同提取' },
  extractor: { page: 'contractExtractor', label: '合同提取' },
  合同提取: { page: 'contractExtractor', label: '合同提取' },

  // 合同台账
  contract: { page: 'contractLedger', label: '合同台账' },
  contracts: { page: 'contractLedger', label: '合同台账' },
  contractledger: { page: 'contractLedger', label: '合同台账' },
  ledger: { page: 'contractLedger', label: '合同台账' },
  合同台账: { page: 'contractLedger', label: '合同台账' },

  // 系统设置
  settings: { page: 'settings', label: '系统设置' },
  system: { page: 'settings', label: '系统设置' },
  系统设置: { page: 'settings', label: '系统设置' },
};

interface ChatMessage {
  role: 'user' | 'ai';
  content: string;
}

export default function GlobalAiAssistant() {
  const location = useLocation();
  const navigate = useNavigate();
  const { navigateTo, setPendingAiAction } = useAppNavigation();

  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [loadingText, setLoadingText] = useState('AI 正在理解您的问题...');
  const [chatHistory, setChatHistory] = useState<string[]>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const [suppressed, setSuppressed] = useState(false);

  const chatMessagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // 大屏（Dashboard）已有独立的 AI 助手，避免出现两个悬浮球
  const isDashboard = location.pathname === '/';

  // ---- 面板打开时自动聚焦输入框 ----
  useEffect(() => {
    if (!chatOpen) return;
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [chatOpen]);

  // ---- AI 回答结束后（chatLoading 变 false）重新聚焦 ----
  useEffect(() => {
    if (chatOpen && !chatLoading) {
      inputRef.current?.focus();
    }
  }, [chatOpen, chatLoading]);

  // ---- 消息自动滚动到底部 ----
  useEffect(() => {
    if (chatOpen) {
      chatMessagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages, chatOpen]);

  // ---- 与页面联动：打开面板 / 临时隐身 ----
  useEffect(() => {
    const handleOpen = () => setChatOpen(true);
    const handleSuppress = (event: Event) => {
      setSuppressed(Boolean((event as CustomEvent<boolean>).detail));
    };
    window.addEventListener(AI_ASSISTANT_OPEN_EVENT, handleOpen);
    window.addEventListener(AI_ASSISTANT_SUPPRESS_EVENT, handleSuppress);
    return () => {
      window.removeEventListener(AI_ASSISTANT_OPEN_EVENT, handleOpen);
      window.removeEventListener(AI_ASSISTANT_SUPPRESS_EVENT, handleSuppress);
    };
  }, []);

  // ---- 把项目/任务动作交给工作台执行 ----
  const dispatchWorkspaceAction = useCallback(
    (action: AiPendingAction) => {
      setPendingAiAction(action);
      navigate('/project-manager');
    },
    [navigate, setPendingAiAction],
  );

  const handleSendChat = useCallback(async () => {
    const question = chatInput.trim();
    if (!question || chatLoading) return;

    setChatHistory(prev => [question, ...prev.filter(q => q !== question)]);
    setHistoryIndex(-1);

    const userMsg: ChatMessage = { role: 'user', content: question };
    setChatMessages(prev => [...prev, userMsg]);
    setChatInput('');
    setChatLoading(true);
    setLoadingText('🤔 AI 正在理解您的问题...');

    const loadingTimer = setInterval(() => {
      setLoadingText(prev => {
        if (prev.includes('理解')) return '📊 正在检索数据库...';
        if (prev.includes('检索')) return '📝 正在生成分析报告...';
        return prev;
      });
    }, 1500);

    try {
      // v20.11.2：附带最近对话，保证“企业/个人”续答能被正确识别
      const history = chatMessages
        .slice(-6)
        .map(msg => ({ role: msg.role, content: msg.content }));

      const resp = await fetch('/api/ai/knowledge-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, mode: 'workspace', history }),
      });
      const result = await resp.json();

      if (result.success) {
        let aiText = result.data.answer;
        console.log('🔍 [全局 AI] 前端已收到 AI 回复:', aiText);

        // OPEN_KPI —— 工作台不支持效能面板，强制覆盖为警告
        const kpiMatch = aiText.match(/\[ACTION:OPEN_KPI:(.*?)\]/);
        if (kpiMatch) {
          aiText =
            '⚠️ 您当前处于员工工作台，无权限访问人员效能面板。如需查阅，请前往指挥大屏。';
        }

        // OPEN_OVERVIEW —— 工作台不支持经营总看板，强制覆盖为警告
        if (aiText.includes('[ACTION:OPEN_OVERVIEW]')) {
          aiText =
            '⚠️ 您当前处于员工工作台，无权限访问经营总看板。如需查阅，请前往指挥大屏。';
        }

        // OPEN_TASK —— 打开任务详情
        const taskMatch = aiText.match(/\[ACTION:OPEN_TASK:(.*?)\]/);
        if (taskMatch) {
          const taskName = taskMatch[1].trim();
          console.log(`🤖 [全局 AI] 成功解析动作：打开任务详情 ${taskName}`);

          setChatOpen(false);

          try {
            const taskResp = await fetch(
              `/api/tasks?search=${encodeURIComponent(taskName)}`,
            );
            const taskData = await taskResp.json();
            if (taskData.success && taskData.data?.length > 0) {
              const targetTask =
                taskData.data.find(
                  (t: any) => t['任务名称'] === taskName,
                ) || taskData.data[0];
              dispatchWorkspaceAction({ type: 'openTask', task: targetTask });
            } else {
              toast.error(`未找到任务：${taskName}`);
            }
          } catch (err: any) {
            console.error('❌ [全局 AI] 打开任务失败:', err?.message || err);
            toast.error(`打开任务失败：${taskName}`);
          }

          aiText = aiText.replace(/\[ACTION:OPEN_TASK:.*?\]/g, '').trim();
        }

        // OPEN_PROJECT —— 按项目名搜索并打开项目详情
        const projectMatches = [
          ...aiText.matchAll(/\[ACTION:OPEN_PROJECT:(.+?)\]/g),
        ];
        if (projectMatches.length > 0) {
          setChatOpen(false);

          for (const match of projectMatches) {
            const projectName = match[1].trim();
            if (!projectName) continue;

            toast.info(`正在为您打开项目：${projectName}`);

            try {
              const projectResp = await fetch(
                `/api/projects?search=${encodeURIComponent(projectName)}&page=1&limit=20`,
              );
              const data = await projectResp.json();
              const rows =
                data.success && Array.isArray(data.data) ? data.data : [];

              if (rows.length === 0) {
                toast.error(`未找到项目：${projectName}`);
                continue;
              }

              const exact = rows.find(
                (item: any) => item.projectName === projectName,
              );
              const target = exact || rows[0];
              console.log(
                `🤖 [全局 AI] 成功解析动作：打开项目详情 ${target.projectName || projectName}`,
              );
              dispatchWorkspaceAction({
                type: 'openProject',
                project: target,
              });
              break;
            } catch (err: any) {
              console.error('❌ [全局 AI] 打开项目失败:', err?.message || err);
              toast.error(`打开项目失败：${projectName}`);
            }
          }
        }

        // NAVIGATE —— 页面跳转（仅接受白名单路由键）
        const navigateMatches = [
          ...aiText.matchAll(/\[ACTION:NAVIGATE:(.+?)\]/g),
        ];
        if (navigateMatches.length > 0) {
          setChatOpen(false);

          for (const match of navigateMatches) {
            const rawTarget = match[1].trim();
            // 兼容大小写、空格、下划线与连字符（如 OA_Approval / print-dist）
            const normalizedKey = rawTarget
              .toLowerCase()
              .replace(/[\s_-]/g, '');
            const config =
              NAVIGATE_PAGE_MAP[normalizedKey] || NAVIGATE_PAGE_MAP[rawTarget];

            if (!config) {
              toast.error(`暂不支持跳转：${rawTarget}`);
              continue;
            }

            toast.info(`正在为您打开${config.label}...`);
            console.log(
              `🤖 [全局 AI] 成功解析动作：跳转 ${config.page}（${rawTarget}）`,
            );
            navigate('/project-manager');
            navigateTo(config.page);
            break;
          }
        }

        // 统一清除所有隐藏动作标记，避免出现在 AI 气泡中
        aiText = aiText.replace(/\[ACTION:[^\]]*\]/g, '').trim();

        if (aiText) {
          setChatMessages(prev => [...prev, { role: 'ai', content: aiText }]);
        }
      } else {
        setChatMessages(prev => [
          ...prev,
          { role: 'ai', content: '抱歉，AI 回答暂时不可用，请稍后重试。' },
        ]);
      }
    } catch (err: any) {
      console.error('❌ [全局 AI] 问答请求失败:', err.message);
      setChatMessages(prev => [
        ...prev,
        { role: 'ai', content: '网络错误，请稍后重试。' },
      ]);
    } finally {
      clearInterval(loadingTimer);
      setChatLoading(false);
      // AI 返回消息结束后，把光标交还给输入框
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [
    chatInput,
    chatLoading,
    chatMessages,
    dispatchWorkspaceAction,
    navigate,
    navigateTo,
  ]);

  if (isDashboard) return null;

  const ballHidden = chatOpen || suppressed;

  return (
    <>
      {/* ============================================================ */}
      {/* AI 悬浮球 —— 全局可用 */}
      {/* ============================================================ */}
      <button
        onClick={() => setChatOpen(true)}
        className={`fixed z-[9999] w-14 h-14 rounded-full bg-gradient-to-br from-cyan-500 to-blue-700 shadow-lg shadow-blue-500/40 flex items-center justify-center transition-all duration-300 hover:scale-110 hover:shadow-blue-500/60 group bottom-20 right-8 ${
          ballHidden ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
        title="AI 智能助手"
      >
        <span className="absolute inset-0 rounded-full bg-cyan-400/30 animate-ping [animation-duration:3s]" />
        <Bot className="size-7 text-white relative z-10" />
        <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-emerald-400 border-2 border-white animate-pulse" />
      </button>

      {/* ============================================================ */}
      {/* Chat Panel */}
      {/* ============================================================ */}
      {chatOpen && (
        <>
          {/* Overlay */}
          <div
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-40"
            onClick={() => setChatOpen(false)}
          />

          {/* Panel */}
          <div className="fixed bottom-24 right-8 w-[420px] max-w-[90vw] h-[600px] max-h-[70vh] bg-white border border-slate-200 rounded-2xl z-50 shadow-2xl shadow-slate-900/10 flex flex-col overflow-hidden animate-in slide-in-from-bottom-4 duration-300">
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50 shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500 to-blue-700 flex items-center justify-center">
                  <Bot className="size-4 text-white" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 leading-tight">
                    🤖 森宇专属智能助手
                  </h3>
                  <p className="text-[10px] text-slate-500">
                    Powered by 通义千问
                  </p>
                </div>
              </div>
              <button
                onClick={() => setChatOpen(false)}
                className="w-7 h-7 rounded-full border border-slate-200 text-slate-500 hover:text-slate-900 hover:border-slate-300 transition-all duration-200 flex items-center justify-center"
              >
                <X size={14} />
              </button>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3 scrollbar-thin scrollbar-thumb-slate-300 scrollbar-track-transparent">
              {chatMessages.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-center">
                  <Bot className="size-10 text-slate-300 mb-2" />
                  <p className="text-slate-500 text-sm">我是你的专属智能助手</p>
                  <p className="text-slate-400 text-xs mt-1">
                    可以问我关于公司、项目或系统的问题
                  </p>
                </div>
              ) : (
                chatMessages.map((msg, idx) => (
                  <div
                    key={idx}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    {msg.role === 'ai' && (
                      <div className="w-7 h-7 rounded-full bg-gradient-to-br from-cyan-500 to-blue-700 flex items-center justify-center shrink-0 mr-2 mt-1">
                        <Bot className="size-3.5 text-white" />
                      </div>
                    )}
                    <div
                      className={`max-w-[80%] px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed whitespace-pre-wrap break-words ${
                        msg.role === 'user'
                          ? 'bg-blue-600 text-white rounded-br-md'
                          : 'bg-slate-50 text-slate-800 rounded-bl-md border border-slate-200'
                      }`}
                    >
                      {msg.content}
                    </div>
                    {msg.role === 'user' && (
                      <div className="w-7 h-7 rounded-full bg-slate-200 flex items-center justify-center shrink-0 ml-2 mt-1">
                        <Users className="size-3.5 text-slate-600" />
                      </div>
                    )}
                  </div>
                ))
              )}
              {chatLoading && (
                <div className="flex items-center gap-2 text-slate-500 text-xs pl-9 animate-pulse">
                  <Loader2 className="size-3 animate-spin" />
                  <span>{loadingText}</span>
                </div>
              )}
              <div ref={chatMessagesEndRef} />
            </div>

            {/* 免责声明 */}
            <div className="text-[10px] text-slate-400 text-center pb-2">
              本回答基于系统检索生成，以现行规范原文与公司正式制度为准，关键决策须人工复核。
            </div>

            {/* Input */}
            <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 shrink-0">
              <div className="flex items-center gap-2">
                <input
                  ref={inputRef}
                  type="text"
                  value={chatInput}
                  onChange={e => setChatInput(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendChat();
                      return;
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault();
                      if (historyIndex < chatHistory.length - 1) {
                        const nextIdx = historyIndex + 1;
                        setHistoryIndex(nextIdx);
                        setChatInput(chatHistory[nextIdx]);
                      }
                      return;
                    }
                    if (e.key === 'ArrowDown') {
                      e.preventDefault();
                      if (historyIndex > 0) {
                        const nextIdx = historyIndex - 1;
                        setHistoryIndex(nextIdx);
                        setChatInput(chatHistory[nextIdx]);
                      } else if (historyIndex === 0) {
                        setHistoryIndex(-1);
                        setChatInput('');
                      }
                      return;
                    }
                  }}
                  placeholder="输入你的问题..."
                  disabled={chatLoading}
                  className="flex-1 px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 transition-all disabled:opacity-50"
                />
                <button
                  onClick={handleSendChat}
                  disabled={!chatInput.trim() || chatLoading}
                  className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0 hover:bg-blue-700 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {chatLoading ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Send className="size-4" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
}
