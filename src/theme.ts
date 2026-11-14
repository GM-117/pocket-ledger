/* ------------------------------------------------------------------ */
/* 主题注册表：ThemeId、展示名、状态栏颜色与图表色板的唯一事实来源。      */
/* 新增主题两步：此处登记 THEMES/THEME_LIST，                          */
/* styles.css 增加 html[data-theme='xxx'] { … } 变量段。               */
/* 注意：index.html 的防闪烁内联脚本里维护了一份 themeColor 映射，       */
/* 修改 themeColor 时需同步（脚本无法读 TS 模块，属有意复制）。          */
/* ------------------------------------------------------------------ */

export type ThemeId = 'light' | 'dark' | 'candy' | 'sakura' | 'journal';

export interface ChartPalette {
  muted: string;
  line: string;
  ink: string;
  border: string;
  green: string;
  red: string;
  primary: string;
  /** 空态占位灰环（比网格线深一档，白底卡片上可辨） */
  ring: string;
  /** 面积渐变用的 rgb 三元组，与 primary/green/red 一一对应 */
  rgb: { primary: string; green: string; red: string };
  /** 分类饼图系列色 */
  series: string[];
}

export interface ThemeMeta {
  id: ThemeId;
  /** 设置页展示名 */
  name: string;
  /** 深色底主题（浅色系风格主题为 false） */
  dark: boolean;
  /** 移动端状态栏 / PWA meta theme-color */
  themeColor: string;
  /** 设置页预览色块 */
  swatch: { bg: string; surface: string; primary: string };
  charts: ChartPalette;
}

/* 默认主题与 shadcn/ui 中性色 tokens 对齐，图表使用独立的语义色板保证可读性。 */
const LIGHT_CHARTS: ChartPalette = {
  muted: '#71717a',
  line: '#e4e4e7',
  ink: '#09090b',
  border: '#ffffff',
  green: '#16a34a',
  red: '#dc2626',
  primary: '#18181b',
  ring: '#e4e4e7',
  rgb: { primary: '24,24,27', green: '22,163,74', red: '220,38,38' },
  series: ['#2563eb', '#16a34a', '#eab308', '#dc2626', '#9333ea', '#0891b2', '#ea580c', '#db2777', '#65a30d'],
};

const DARK_CHARTS: ChartPalette = {
  muted: '#a1a1aa',
  line: '#27272a',
  ink: '#fafafa',
  border: '#111113',
  green: '#4ade80',
  red: '#f87171',
  primary: '#fafafa',
  ring: '#27272a',
  rgb: { primary: '250,250,250', green: '74,222,128', red: '248,113,113' },
  series: ['#60a5fa', '#4ade80', '#facc15', '#f87171', '#c084fc', '#22d3ee', '#fb923c', '#f472b6', '#a3e635'],
};

export const THEMES: Record<ThemeId, ThemeMeta> = {
  light: {
    id: 'light',
    name: '简约浅色',
    dark: false,
    themeColor: '#fafafa',
    swatch: { bg: '#fafafa', surface: '#ffffff', primary: '#18181b' },
    charts: LIGHT_CHARTS,
  },
  dark: {
    id: 'dark',
    name: '简约深色',
    dark: true,
    themeColor: '#09090b',
    swatch: { bg: '#09090b', surface: '#111113', primary: '#fafafa' },
    charts: DARK_CHARTS,
  },
  candy: {
    id: 'candy',
    name: '糖果卡通',
    dark: false,
    themeColor: '#ff7096',
    swatch: { bg: '#fdf2f7', surface: '#ffffff', primary: '#ff7096' },
    charts: {
      muted: '#a08598',
      line: '#ffe3ec',
      ink: '#3d2c3e',
      border: '#ffffff',
      green: '#1fc08e',
      red: '#f45b69',
      primary: '#ff7096',
      ring: '#f9dbe7',
      rgb: { primary: '255,112,150', green: '31,192,142', red: '244,91,105' },
      series: ['#ff7096', '#ffc24b', '#4cc9f0', '#9d6bff', '#2ecf9a', '#ff9f43', '#f278b5', '#59b8ff', '#a8d94e'],
    },
  },
  sakura: {
    id: 'sakura',
    name: '樱花少女',
    dark: false,
    themeColor: '#d98cc0',
    swatch: { bg: '#fbf3f8', surface: '#ffffff', primary: '#d97fb8' },
    charts: {
      muted: '#a893a3',
      line: '#f3e2ec',
      ink: '#4a3a47',
      border: '#ffffff',
      green: '#6faf78',
      red: '#e57373',
      primary: '#d97fb8',
      ring: '#f0dce8',
      rgb: { primary: '217,127,184', green: '111,175,120', red: '229,115,115' },
      series: ['#d97fb8', '#9d8cff', '#f2a65a', '#6fc7b9', '#e57373', '#b5cc6e', '#8fb7e8', '#e8a2c8', '#c9a2e8'],
    },
  },
  journal: {
    id: 'journal',
    name: '手账时光',
    dark: false,
    themeColor: '#a97c50',
    swatch: { bg: '#f5efe3', surface: '#fffdf7', primary: '#a97c50' },
    charts: {
      muted: '#9a8c78',
      line: '#e8ddc6',
      ink: '#4a3f33',
      border: '#ffffff',
      green: '#7a9455',
      red: '#c25b4e',
      primary: '#a97c50',
      ring: '#ddcfae',
      rgb: { primary: '169,124,80', green: '122,148,85', red: '194,91,78' },
      series: ['#a97c50', '#7a9455', '#c25b4e', '#6b8cae', '#b98a2f', '#8a6f9e', '#c97b63', '#5f8a72', '#b5547c'],
    },
  },
};

/** 设置页宫格顺序 */
export const THEME_LIST: ThemeMeta[] = [THEMES.light, THEMES.dark, THEMES.candy, THEMES.sakura, THEMES.journal];

/** 兜底取主题：localStorage 被手动改坏时按浅色渲染，避免 undefined 崩溃 */
export function getTheme(id: ThemeId | string): ThemeMeta {
  return THEMES[id as ThemeId] ?? THEMES.light;
}
