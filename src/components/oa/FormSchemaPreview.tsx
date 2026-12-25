import { useState } from 'react';
import { Monitor, Smartphone, Search, Upload, Plus } from 'lucide-react';

// ============================================================
// v20.31.8：审批流表单设计器实时预览（只读）
// 按 form_schema 的 colSpan 模拟发起页布局；支持电脑端/手机端切换
// ============================================================
export interface PreviewTableColumn {
  key: string;
  type: string;
  title: string;
  required?: boolean;
  options?: string[];
}

export interface PreviewFormField {
  key: string;
  type: string;
  title: string;
  required?: boolean;
  colSpan?: number;
  placeholder?: string;
  options?: string[];
  columns?: PreviewTableColumn[];
  default?: any;
}

type PreviewDevice = 'desktop' | 'mobile';

const PREVIEW_COLSPANS = [1, 2, 3, 6];

function normalizePreviewColSpan(value: unknown): number {
  const num = Number(value);
  return PREVIEW_COLSPANS.includes(num) ? num : 6;
}

const inputCls = 'w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-slate-500 text-sm cursor-not-allowed';

function defaultString(field: PreviewFormField): string {
  const d = field.default;
  if (d === undefined || d === null) return '';
  return String(d);
}

function renderPreviewControl(field: PreviewFormField) {
  const placeholder = field.placeholder || `请输入${field.title || field.key}`;
  const options = Array.isArray(field.options) ? field.options.filter(Boolean) : [];

  switch (field.type) {
    case 'text':
      return <input type="text" disabled defaultValue={defaultString(field)} placeholder={placeholder} className={inputCls} />;
    case 'textarea':
      return <textarea disabled rows={3} defaultValue={defaultString(field)} placeholder={placeholder} className={`${inputCls} resize-none`} />;
    case 'number':
      return <input type="number" disabled defaultValue={defaultString(field)} placeholder={placeholder} className={inputCls} />;
    case 'date':
      return <input type="date" disabled defaultValue={defaultString(field)} className={inputCls} />;
    case 'select':
      return (
        <div className="flex gap-2 flex-wrap">
          {options.length > 0 ? options.map((option) => (
            <button
              key={option}
              type="button"
              disabled
              className="px-3 py-1.5 rounded-lg text-xs font-medium border bg-white text-slate-500 border-slate-200 cursor-not-allowed"
            >
              {option}
            </button>
          )) : (
            <span className="text-xs text-slate-400">（未配置选项）</span>
          )}
        </div>
      );
    case 'radio':
      return (
        <div className="flex gap-4 flex-wrap py-1.5">
          {options.length > 0 ? options.map((option) => (
            <label key={option} className="inline-flex items-center gap-1.5 text-xs text-slate-600 pointer-events-none">
              <input type="radio" name={`preview-${field.key}-${option}`} disabled defaultChecked={false} className="accent-emerald-600" />
              {option}
            </label>
          )) : (
            <span className="text-xs text-slate-400">（未配置选项）</span>
          )}
        </div>
      );
    case 'checkbox':
      return (
        <div className="flex gap-4 flex-wrap py-1.5">
          {options.length > 0 ? options.map((option) => (
            <label key={option} className="inline-flex items-center gap-1.5 text-xs text-slate-600 pointer-events-none">
              <input type="checkbox" disabled defaultChecked={false} className="accent-emerald-600" />
              {option}
            </label>
          )) : (
            <span className="text-xs text-slate-400">（未配置选项）</span>
          )}
        </div>
      );
    case 'dateRange':
      return (
        <div className="flex items-center gap-2">
          <input type="date" disabled className={`${inputCls} flex-1 min-w-0`} />
          <span className="text-xs text-slate-400 shrink-0">~</span>
          <input type="date" disabled className={`${inputCls} flex-1 min-w-0`} />
        </div>
      );
    case 'user':
      return (
        <div className="space-y-1.5">
          <div className="relative">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <input
              type="text"
              disabled
              placeholder="搜索姓名 / 拼音全拼 / 首字母（如 zs）"
              className={`${inputCls} pl-8 py-1.5 text-xs`}
            />
          </div>
          <select disabled defaultValue="" className={inputCls}>
            <option value="">请选择人员</option>
          </select>
        </div>
      );
    case 'department':
      return (
        <select disabled defaultValue="" className={inputCls}>
          <option value="">请选择部门</option>
        </select>
      );
    case 'attachment':
      return (
        <div className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border-2 border-dashed border-slate-300 text-xs font-medium text-slate-500 cursor-not-allowed">
          <Upload size={14} /> 上传附件
        </div>
      );
    case 'table': {
      const columns = Array.isArray(field.columns) ? field.columns : [];
      return (
        <div
          data-testid={`oa-form-preview-table-${field.key}`}
          className="overflow-x-auto rounded-lg border border-slate-200"
        >
          <table className="min-w-full text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                {columns.length > 0 ? columns.map((col) => (
                  <th key={col.key} className="px-3 py-2 text-left font-medium whitespace-nowrap">
                    {col.title || col.key}
                    {col.required && <span className="text-red-400"> *</span>}
                  </th>
                )) : (
                  <th className="px-3 py-2 text-left font-medium">明细</th>
                )}
                <th className="px-2 py-2 w-8" />
              </tr>
            </thead>
            <tbody>
              <tr data-testid={`oa-form-preview-table-row-${field.key}-0`} className="border-t border-slate-100">
                {columns.length > 0 ? columns.map((col) => (
                  <td key={col.key} className="px-2 py-2 align-top">
                    {col.type === 'select' ? (
                      <select disabled defaultValue="" className={`${inputCls} w-full min-w-[90px] py-1 text-xs`}>
                        <option value="">请选择</option>
                      </select>
                    ) : (
                      <input
                        type={col.type === 'number' ? 'number' : col.type === 'date' ? 'date' : 'text'}
                        disabled
                        placeholder={col.title || col.key}
                        className={`${inputCls} w-full min-w-[80px] py-1 text-xs`}
                      />
                    )}
                  </td>
                )) : (
                  <td className="px-2 py-2 align-top">
                    <input disabled placeholder="请输入" className={`${inputCls} w-full py-1 text-xs`} />
                  </td>
                )}
                <td className="px-2 py-2 align-top text-slate-300">
                  <Plus size={13} />
                </td>
              </tr>
            </tbody>
          </table>
          <div className="border-t border-slate-100 p-2">
            <button
              type="button"
              disabled
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 opacity-60 cursor-not-allowed"
            >
              <Plus size={13} /> 添加一行
            </button>
          </div>
        </div>
      );
    }
    default:
      return <input disabled placeholder={`不支持预览的字段类型：${field.type}`} className={inputCls} />;
  }
}

export default function FormSchemaPreview({ schema }: { schema: PreviewFormField[] }) {
  const [device, setDevice] = useState<PreviewDevice>('desktop');

  return (
    <div
      data-testid="oa-form-preview-panel"
      data-device={device}
      className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col min-h-[320px]"
    >
      <div className="flex items-start justify-between gap-2 mb-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-800">实时预览</h3>
          <p className="text-[11px] text-slate-400 mt-0.5">只读预览，按字段 colSpan 排版</p>
        </div>
        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 shrink-0" role="group" aria-label="预览设备">
          <button
            type="button"
            data-testid="oa-form-preview-mode-desktop"
            aria-pressed={device === 'desktop'}
            onClick={() => setDevice('desktop')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
              device === 'desktop' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            <Monitor size={12} /> 电脑端
          </button>
          <button
            type="button"
            data-testid="oa-form-preview-mode-mobile"
            aria-pressed={device === 'mobile'}
            onClick={() => setDevice('mobile')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
              device === 'mobile' ? 'bg-white text-emerald-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            <Smartphone size={12} /> 手机端
          </button>
        </div>
      </div>

      {schema.length === 0 ? (
        <div
          data-testid="oa-form-preview-empty"
          className="flex-1 flex items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-400 py-10"
        >
          暂未配置字段，预览为空
        </div>
      ) : (
        <div className={device === 'mobile' ? 'mx-auto w-full max-w-[375px] rounded-2xl border-2 border-slate-200 bg-slate-50 p-3' : ''}>
          {device === 'mobile' && (
            <div className="mb-2 text-center text-[10px] text-slate-400">手机端预览 · 字段强制单列</div>
          )}
          <div data-testid="oa-form-preview-grid" data-device={device} className="grid grid-cols-6 gap-3">
            {schema.map((field) => {
              const effectiveColSpan = device === 'mobile' ? 6 : normalizePreviewColSpan(field.colSpan);
              return (
                <div
                  key={field.key}
                  data-testid={`oa-form-preview-field-${field.key}`}
                  data-col-span={effectiveColSpan}
                  data-field-type={field.type}
                  style={{ gridColumn: `span ${effectiveColSpan} / span ${effectiveColSpan}` }}
                  className="min-w-0"
                >
                  {field.type === 'description' ? (
                    <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2.5 text-xs text-slate-500 whitespace-pre-wrap">
                      {field.placeholder || field.title}
                    </div>
                  ) : (
                    <>
                      <label className="block text-xs font-medium text-slate-600 mb-1.5">
                        {field.title}
                        {field.required && <span className="text-red-400"> *</span>}
                      </label>
                      {renderPreviewControl(field)}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
