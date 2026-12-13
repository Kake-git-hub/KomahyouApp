// 「他教室のバックアップを検証用教室(開発用教室・テスト教室)へ読み込む(Feature B)」の権限の判定(純関数)。
// 2026-12-14 に index.ts から切り出した(挙動は切り出し前と同じ)。開発用教室が会社ごとに 1 つになった
// (オーナー決定 2026-12-14・docs/spec-multi-tenant.md §7-14)ので、「同じ会社の中だけで動く」ことをテストで固定するため。
//
// ★会社をまたぐ道は作らない: どの判定も「呼び出しで指定した会社(workspaceKey)」で検証用教室かを引く。
//   member は呼び出し側が workspaces/{workspaceKey}/members から読んだもの、教室一覧も同じ会社のもの
//   (index.ts の配線は developmentBackupAccess.test.ts の字面テストで固定)。
import { isDevelopmentClassroomIdentity } from './developmentClassroomIdentity'

/** 判定に使う member の欄(Firestore の文書のまま渡してよい)。 */
export type DevelopmentBackupMember = {
  role?: unknown
  assignedClassroomId?: unknown
}

export type DevelopmentBackupAccessDecision =
  | { allowed: true; isDeveloper: true }
  | { allowed: true; isDeveloper: false; developmentClassroomId: string }
  | { allowed: false; reason: 'not-member' | 'not-development-classroom' }

/**
 * 読み込み元の一覧(listDevelopmentClassroomBackupSources)を出してよいか。
 * 許可: 開発者、または【その会社の検証用教室の室長】(サンドボックスのため任意教室を読み込める)。
 * 担当教室 ID は前後の空白を落として、その会社の登録台帳で引く(教室名は見ない)。
 */
export function resolveDevelopmentBackupAccessDecision(
  workspaceKey: string,
  member: DevelopmentBackupMember | null | undefined,
): DevelopmentBackupAccessDecision {
  if (!member) return { allowed: false, reason: 'not-member' }
  if (member.role === 'developer') return { allowed: true, isDeveloper: true }
  const assignedId = typeof member.assignedClassroomId === 'string' ? member.assignedClassroomId.trim() : ''
  if (assignedId && isDevelopmentClassroomIdentity({ workspaceKey, classroomId: assignedId })) {
    return { allowed: true, isDeveloper: false, developmentClassroomId: assignedId }
  }
  return { allowed: false, reason: 'not-development-classroom' }
}

/**
 * 読み込み元として選べる教室: その会社の検証用教室(開発用教室・テスト教室)を除いた全教室を名前順に。
 * サンドボックス同士のコピーはしない。
 */
export function selectDevelopmentBackupSourceClassrooms<T extends { id: string; name: string }>(
  workspaceKey: string,
  classrooms: readonly T[],
): T[] {
  return classrooms
    .filter((classroom) => !isDevelopmentClassroomIdentity({ workspaceKey, classroomId: classroom.id }))
    .sort((left, right) => left.name.localeCompare(right.name, 'ja'))
}

/**
 * 教室 1 つ分のサーバーバックアップを取ってよいか(downloadClassroomFromServerAutoBackup)。
 * 許可: 開発者 / 自分の担当教室 / その会社の検証用教室の室長(任意教室を自教室へ読み込むため)。
 */
export function canDownloadClassroomServerBackup(input: {
  workspaceKey: string
  member: DevelopmentBackupMember | null | undefined
  classroomId: string
}): boolean {
  const { workspaceKey, member, classroomId } = input
  if (!member) return false
  if (member.role === 'developer' || member.assignedClassroomId === classroomId) return true
  // 自分の担当教室が「その会社で登録済みの検証用教室」かだけを見る(教室名は判定に使わないので doc は読まない)。
  if (typeof member.assignedClassroomId === 'string' && member.assignedClassroomId) {
    return isDevelopmentClassroomIdentity({ workspaceKey, classroomId: member.assignedClassroomId })
  }
  return false
}
