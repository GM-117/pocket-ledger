import { type ReactNode, useState } from 'react';
import { useStore } from '../store';
import { useSyncStatus, syncText } from '../sync/status';
import { SyncPanel } from './CloudPanels';
import {
  BrandIcon,
  CameraIcon,
  ChevronDownIcon,
  GearIcon,
  LIcon,
  MoonIcon,
  PlusIcon,
  QuestionIcon,
  SunIcon,
  TAB_ICON_SETS,
} from './icons';

export type TabKey = 'detail' | 'assets' | 'calendar' | 'stats';

const TAB_META: { key: TabKey; label: string }[] = [
  { key: 'detail', label: '明细' },
  { key: 'assets', label: '资产' },
  { key: 'calendar', label: '日历' },
  { key: 'stats', label: '图表' },
];

const PAGE_META: Record<TabKey, { title: string; eyebrow: string; description: string }> = {
  detail: { title: '收支明细', eyebrow: '工作台', description: '记录每一笔收支，掌握本月资金流动。' },
  assets: { title: '资产总览', eyebrow: '财务管理', description: '集中查看账户、负债与净资产变化。' },
  calendar: { title: '收支日历', eyebrow: '账单视图', description: '按日期回顾账单，发现每天的收支节奏。' },
  stats: { title: '统计分析', eyebrow: '数据洞察', description: '通过趋势和构成，了解你的财务表现。' },
};

interface LayoutProps {
  tab: TabKey;
  onTab: (t: TabKey) => void;
  onAdd: () => void;
  /** 顶栏相机 → 截图 / 文字识别记账。不传即不渲染入口（功能开关见 App.tsx 的 SHOW_SCAN） */
  onScan?: () => void;
  /** 顶右账本芯片 → 打开账本管理（切换/创建/编辑/删除） */
  onOpenBooks: () => void;
  /** 顶栏帮助按钮 → 打开使用引导 */
  onOpenGuide: () => void;
  /** 顶栏 ⚙ → 打开设置（数据管理：导出 / 导入 / 模拟数据 / 清空） */
  onOpenSettings: () => void;
  children: ReactNode;
}

export function Layout({ tab, onTab, onAdd, onScan, onOpenBooks, onOpenGuide, onOpenSettings, children }: LayoutProps) {
  const books = useStore((s) => s.books);
  const activeBookId = useStore((s) => s.activeBookId);
  const setActiveBook = useStore((s) => s.setActiveBook);
  const theme = useStore((s) => s.theme);
  const toggleTheme = useStore((s) => s.toggleTheme);
  const [syncOpen, setSyncOpen] = useState(false);
  const syncStatus = useSyncStatus((s) => s.status);
  const pending = useSyncStatus((s) => s.pending);
  // 风格主题使用专属底栏图标包（糖果 / 樱花 / 手账），简约深浅沿用基础图标
  const tabIcons = TAB_ICON_SETS[theme];
  const TABS = TAB_META.map((t) => {
    const Icon = tabIcons[t.key];
    return { ...t, icon: <Icon /> };
  });
  const activeBook = books.find((b) => b.id === activeBookId) ?? books[0];
  const themeBtn = (
    <button
      className="theme-btn"
      onClick={toggleTheme}
      aria-label={theme === 'light' ? '切换到深色主题' : '切换到简约浅色主题'}
    >
      {theme === 'light' ? (
        <MoonIcon size={17} />
      ) : theme === 'dark' ? (
        <SunIcon size={17} />
      ) : (
        // 风格主题：显示当前主题色圆点，点击回简约浅色
        <span className="theme-dot" aria-hidden="true" />
      )}
    </button>
  );
  const scanBtn = onScan ? (
    <button className="theme-btn" onClick={onScan} aria-label="截图记账">
      <CameraIcon size={17} />
    </button>
  ) : null;
  const guideBtn = (
    <button className="theme-btn" onClick={onOpenGuide} aria-label="使用指南">
      <QuestionIcon size={17} />
    </button>
  );
  const settingsBtn = (
    <button className="theme-btn" onClick={onOpenSettings} aria-label="设置">
      <GearIcon size={17} />
    </button>
  );

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-logo">
            <BrandIcon size={20} />
          </span>
          <span>
            口袋记账
            <small>PocketLedger</small>
          </span>
        </div>
        <button className="btn primary side-add" onClick={onAdd}>
          <PlusIcon size={16} /> 记一笔
        </button>
        <div className="side-label">
          <span>工作台</span>
        </div>
        <nav className="side-nav" aria-label="主要导航">
          {TABS.map((t) => (
            <button key={t.key} className={tab === t.key ? 'active' : ''} onClick={() => onTab(t.key)} aria-current={tab === t.key ? 'page' : undefined}>
              {t.icon}
              {t.label}
            </button>
          ))}
        </nav>
        <div className="side-label">
          <span>我的账本</span>
          <button className="side-label-btn" onClick={onOpenBooks} title="新建 / 编辑 / 删除账本">
            管理
          </button>
        </div>
        <div className="side-books">
          {books.map((b) => (
            <button
              key={b.id}
              className={'side-book' + (b.id === activeBook?.id ? ' active' : '')}
              style={b.id === activeBook?.id ? { color: b.color } : undefined}
              onClick={() => setActiveBook(b.id)}
            >
              <LIcon emoji={b.emoji} size={16} />
              <span>{b.name}</span>
              {b.id === activeBook?.id && <span className="side-book-active" aria-label="当前账本" />}
            </button>
          ))}
          {books.length === 0 && <p className="side-books-empty">还没有账本，点「管理」创建</p>}
        </div>
        <div className="sidebar-footer">
          <button className="storage-status storage-button" onClick={() => setSyncOpen(true)}>
            <span className={`storage-status-icon ${syncStatus}`}><span /></span>
            <span><b>{syncText[syncStatus]}</b><small>{pending ? `${pending} 项待同步` : '本地持久化 · 云端备份'}</small></span>
          </button>
          <div className="side-actions">
            {scanBtn}
            {guideBtn}
            {themeBtn}
            {settingsBtn}
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-heading">
            <span className="topbar-eyebrow">{PAGE_META[tab].eyebrow}</span>
            <div className="topbar-title-row">
              <h1>{PAGE_META[tab].title}</h1>
              <button className={`topbar-status ${syncStatus}`} onClick={() => setSyncOpen(true)}><span /> {syncText[syncStatus]}{pending ? ` · ${pending}` : ''}</button>
            </div>
            <p>{PAGE_META[tab].description}</p>
          </div>
          <div className="topbar-right">
            <div className="topbar-actions">
              {scanBtn}
              {guideBtn}
              {themeBtn}
              {settingsBtn}
            </div>
            {activeBook && (
              <button
                className="book-chip"
                style={{ color: activeBook.color }}
                onClick={onOpenBooks}
                title="切换 / 管理账本"
              >
                <LIcon emoji={activeBook.emoji} size={15} />
                <span>{activeBook.name}</span>
                <ChevronDownIcon size={12} className="book-chip-chev" />
              </button>
            )}
          </div>
        </header>

        <main className="content">{children}</main>
      </div>

      <button className="fab" onClick={onAdd} aria-label="记一笔">
        <PlusIcon />
      </button>

      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.key} className={'tab-item' + (tab === t.key ? ' active' : '')} onClick={() => onTab(t.key)}>
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
      {syncOpen && <SyncPanel onClose={() => setSyncOpen(false)} />}
    </div>
  );
}
