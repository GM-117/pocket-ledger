import type { CloudData } from '@pocket-ledger/shared';
import { dataOf } from './database.js';
import { commitLocal, getLocalSnapshot } from './repository.js';
import { diffCloudData } from '../sync/diff.js';

export interface DevicePreferences {
  activeBookId?: string;
  hideAmounts?: boolean;
  theme?: string;
  guideSeen?: boolean;
}

const PREFERENCES_KEY = 'pl.device.preferences';
let activeUserId = 'device';
let hydrated = false;
let queue: Promise<void> = Promise.resolve();
let persistenceErrorHandler: (message: string) => void = () => undefined;
let localCommitHandler: () => void = () => undefined;

export function setRuntimeUser(userId: string) { activeUserId = userId; }
export function setHydrated(value: boolean) { hydrated = value; }
export function onPersistenceError(handler: (message: string) => void) { persistenceErrorHandler = handler; }
export function onLocalCommit(handler: () => void) { localCommitHandler = handler; }

export function loadPreferences(): DevicePreferences {
  try { return JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? '{}') as DevicePreferences; }
  catch { return {}; }
}

export function savePreferences(value: DevicePreferences) {
  try { localStorage.setItem(PREFERENCES_KEY, JSON.stringify(value)); } catch { /* 设备偏好失败不影响账目 */ }
}

export function persistTransition(previous: CloudData, current: CloudData & DevicePreferences) {
  savePreferences({ activeBookId: current.activeBookId, hideAmounts: current.hideAmounts, theme: current.theme, guideSeen: current.guideSeen });
  if (!hydrated) return;
  const before = dataOf(previous);
  const after = dataOf(current);
  if (JSON.stringify(before) === JSON.stringify(after)) return;
  const userId = activeUserId;
  queue = queue.then(async () => {
    const snapshot = await getLocalSnapshot(userId);
    if (!snapshot) throw new Error('本地数据尚未初始化');
    const operations = diffCloudData(before, after, snapshot.versions);
    await commitLocal(userId, { ...snapshot, data: after }, operations);
    localCommitHandler();
  }).catch((error) => {
    persistenceErrorHandler(error instanceof Error ? error.message : '本地保存失败');
  });
}

export const waitForPersistence = () => queue;
