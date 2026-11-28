import { create } from 'zustand';
import type { AuthUser } from '@pocket-ledger/shared';

export type SyncStatus = 'loading' | 'signed_out' | 'offline' | 'idle' | 'syncing' | 'error' | 'conflict' | 'migration_required';

interface SyncState {
  status: SyncStatus;
  user: AuthUser | null;
  pending: number;
  conflicts: number;
  lastSyncedAt: string | null;
  message: string;
  set: (value: Partial<SyncState>) => void;
}

export const useSyncStatus = create<SyncState>((set) => ({
  status: 'loading', user: null, pending: 0, conflicts: 0, lastSyncedAt: null, message: '',
  set: (value) => set(value),
}));

export const syncText: Record<SyncStatus, string> = {
  loading: '正在恢复本地数据', signed_out: '未登录', offline: '离线 · 本地已保存', idle: '云端已同步',
  syncing: '正在同步', error: '同步失败', conflict: '有冲突待处理', migration_required: '需要选择迁移方式',
};
