import { useEffect, useState } from 'react';
import { localDb, type ConflictItem } from '../db/database.js';
import { chooseCloudForMigration, chooseLocalForMigration, logout, resolveConflict, synchronize } from '../sync/engine.js';
import { useSyncStatus, syncText } from '../sync/status.js';
import { useStore } from '../store.js';
import { Modal } from './Modal.js';

function downloadLocalBackup() {
  const blob = new Blob([useStore.getState().exportJSON()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `pocket-ledger-before-migration-${new Date().toISOString().slice(0, 10)}.json`;
  a.click(); URL.revokeObjectURL(url);
}

export function MigrationGate() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const choose = async (choice: 'local' | 'remote') => {
    if (!window.confirm(choice === 'local' ? '使用此浏览器数据覆盖云端？建议先下载备份。' : '使用云端数据？此浏览器未迁移的数据将不再作为当前账本。')) return;
    setBusy(true); setError('');
    try { await (choice === 'local' ? chooseLocalForMigration() : chooseCloudForMigration()); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '迁移失败'); }
    finally { setBusy(false); }
  };
  return (
    <div className="modal-overlay migration-overlay">
      <div className="modal migration-card" role="dialog" aria-label="首次数据迁移">
        <h2>发现两份账本数据</h2>
        <p>云端已有数据，此浏览器也保存过账本。为避免丢失，系统不会自动合并或覆盖。</p>
        <button className="btn" onClick={downloadLocalBackup} disabled={busy}>先下载此浏览器完整备份</button>
        <div className="migration-options">
          <button className="migration-option" onClick={() => void choose('local')} disabled={busy}>
            <b>保留此浏览器数据</b><span>通过同步操作替换云端当前数据，其他设备随后会收到变更。</span>
          </button>
          <button className="migration-option" onClick={() => void choose('remote')} disabled={busy}>
            <b>使用云端数据</b><span>此浏览器改用云端账本；建议先下载本地备份。</span>
          </button>
        </div>
        {error && <p className="auth-error">{error}</p>}
      </div>
    </div>
  );
}

export function SyncPanel({ onClose }: { onClose: () => void }) {
  const { user, status, pending, conflicts, lastSyncedAt, message } = useSyncStatus();
  const [items, setItems] = useState<ConflictItem[]>([]);
  const [error, setError] = useState('');
  const load = () => { if (user) void localDb.conflicts.where('userId').equals(user.id).toArray().then(setItems); };
  useEffect(load, [user, conflicts]);
  const doLogout = async () => {
    if (!window.confirm('退出后会清理此设备的云端本地副本，确定退出吗？')) return;
    try { await logout(); } catch (reason) { setError(reason instanceof Error ? reason.message : '退出失败'); }
  };
  return (
    <Modal title="云端同步" onClose={onClose} className="sync-modal">
      <div className="sync-account"><div><b>{user?.username}</b><small>{syncText[status]}</small></div><span className={`sync-dot ${status}`} /></div>
      <div className="sync-metrics"><div><b>{pending}</b><span>待同步</span></div><div><b>{conflicts}</b><span>待处理冲突</span></div></div>
      <p className="sync-time">最后成功同步：{lastSyncedAt ? new Date(lastSyncedAt).toLocaleString('zh-CN') : '尚未同步'}</p>
      {(message || error) && <p className="sync-message">{error || message}</p>}
      <button className="btn primary sync-now" onClick={() => void synchronize()} disabled={status === 'syncing'}>{status === 'syncing' ? '正在同步…' : '立即同步'}</button>
      {items.length > 0 && <div className="conflict-list"><h3>需要选择保留版本</h3>{items.map((item) => (
        <details className="conflict-item" key={item.operationId} open>
          <summary>{item.local.kind} · {item.local.entityId.slice(0, 8)}</summary>
          <div className="conflict-columns"><pre>{JSON.stringify(item.local.payload ?? '本机删除', null, 2)}</pre><pre>{JSON.stringify(item.remote.payload ?? '云端删除', null, 2)}</pre></div>
          <div className="conflict-actions"><button className="btn" onClick={() => void resolveConflict(item.operationId, 'local')}>保留本机</button><button className="btn" onClick={() => void resolveConflict(item.operationId, 'remote')}>使用云端</button></div>
        </details>
      ))}</div>}
      <button className="btn danger-outline sync-logout" onClick={() => void doLogout()}>退出登录并清理本机副本</button>
    </Modal>
  );
}
