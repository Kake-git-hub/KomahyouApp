// ソースの文字列を読む配線テスト用: コマ表の画面と、そこから別ファイルへ移した計算関数(2026-12-23 作業 7)を 1 本の文字列にして返す。
// 計算関数をさらに別ファイルへ移すときは、下の一覧へファイルを足す(「無いこと」を調べるテストの範囲が狭まらないようにする)。
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const BOARD_SOURCE_FILES = [
  'ScheduleBoardScreen.tsx',
  'boardFoundation.ts',
  'boardManagedWeek.ts',
  'boardWholeDayTransfer.ts',
  'boardHolidayWithdraw.ts',
  'boardTemplateReapply.ts',
  'boardMoveAbsence.ts',
  'boardAutoAssign.ts',
] as const

const boardDirectory = dirname(fileURLToPath(import.meta.url))

export function readBoardSourceFile(fileName: string): string {
  return readFileSync(resolve(boardDirectory, fileName), 'utf8')
}

export function readBoardSource(): string {
  return BOARD_SOURCE_FILES.map(readBoardSourceFile).join('\n')
}
