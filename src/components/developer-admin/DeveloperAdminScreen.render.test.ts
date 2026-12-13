// 開発者画面(管理画面の最初のページ)の描画スモーク(react-dom/server・2026-12-14)。
// 描画テスト環境(jsdom)は入れていないので、サーバー描画で「例外なく描け、出すべき区画が出て、外した区画が出ない」ことだけを見る
// (作法は DeveloperDashboardScreen.render.test.ts と同じ)。

import { readFileSync } from 'node:fs'
import { createElement, type ComponentProps } from 'react'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { DeveloperAdminScreen } from './DeveloperAdminScreen'

type Props = ComponentProps<typeof DeveloperAdminScreen>

const noop = () => {}

function buildProps(): Props {
  return {
    currentUser: { id: 'dev-1', name: '開発者', email: '', role: 'developer', assignedClassroomId: null },
    authMode: 'firebase',
    firebaseProjectId: 'example-project',
    persistenceMessage: '',
    developerCloudBackupEnabled: false,
    developerCloudBackupFolderName: '',
    developerCloudBackupStatus: '',
    onConnectDeveloperCloudBackupFolder: noop,
    onDisconnectDeveloperCloudBackupFolder: noop,
    classrooms: [],
    users: [],
    actingClassroomId: null,
    onAddClassroom: noop,
    serverAutoBackupSummaries: [],
    serverAutoBackupLoading: false,
    serverAutoBackupDiagnostics: [],
    onLoadServerAutoBackupSummaries: noop,
    onTriggerServerAutoBackup: noop,
    onRestoreServerAutoBackup: noop,
    bulkTemporarySuspensionReason: '',
    onBulkTemporarySuspensionReasonChange: noop,
    areAllContractedClassroomsTemporarilySuspended: false,
    onToggleContractedClassroomsTemporarySuspension: noop,
    onUpdateClassroom: noop,
    onReplaceClassroomManagerUid: noop,
    onExportWorkspaceBackup: noop,
    onImportWorkspaceBackup: noop,
    onRestoreAutoBackup: noop,
    onLoadStudentHistory: noop,
    studentHistoryState: null,
    onCloseStudentHistory: noop,
    restoreModalState: null,
    onToggleRestoreClassroom: noop,
    onSelectAllRestoreClassrooms: noop,
    onClearAllRestoreClassrooms: noop,
    onConfirmRestoreSelection: noop,
    onCancelRestoreSelection: noop,
    onDeleteClassroom: noop,
    onOpenClassroom: noop,
    onLogout: noop,
  } as unknown as Props
}

// オーナー指示(2026-12-14・全社共通): 開発者画面から「Blaze 無料枠の目安」を外した。
describe('開発者画面: Blaze 無料枠の目安を出さない(2026-12-14)', () => {
  it('Firebase 接続のときも「Blaze 無料枠の目安」の区画が出ない(以前の見積りの値を渡されても出さない)', () => {
    const props = {
      ...buildProps(),
      // 以前 App が渡していた見積り。画面がまだ受け取って描いていたら、ここで「Blaze」が出て落ちる。
      blazeFreeTierEstimate: {
        currentClassroomCount: 3,
        currentWorkspaceDailyBytes: 1,
        currentWorkspaceRetentionBytes: 1,
        currentWorkspaceUsageRate: 12.5,
        currentWorkspaceMaxRetentionDays: 1,
        estimatedAverageClassroomBytes: 1,
        estimatedReferenceDailyBytes: 1,
        estimatedReferenceRetentionBytes: 1,
        estimatedReferenceUsageRate: 1,
        estimatedReferenceMaxRetentionDays: 1,
        referenceClassroomCount: 50,
        estimatedRetainedBackupCount: 541,
        freeTierStorageBytes: 5_000_000_000,
      },
    } as unknown as Props
    const html = renderToString(createElement(DeveloperAdminScreen, props))
    expect(html).toContain('サーバーバックアップ')
    expect(html).not.toContain('Blaze')
    expect(html).not.toContain('無料枠')
  })

  it('App は見積りを計算せず、画面へも渡さない(全体を文字列にする重い計算も無くなる)', () => {
    const app = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8')
    expect(app).not.toContain('blazeFreeTierEstimate')
    expect(app).not.toContain('BlazeFreeTierEstimate')
    expect(app).not.toContain('BLAZE_STORAGE_FREE_TIER_BYTES')
    const screen = readFileSync(new URL('./DeveloperAdminScreen.tsx', import.meta.url), 'utf8')
    expect(screen).not.toContain('blazeFreeTierEstimate')
  })
})
