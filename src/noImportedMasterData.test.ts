// 初期値として取り込んでいた名簿データ(importedMasterData)が、公開リポジトリと配布物へ戻らないことの見張り。
// 初期値は initialTeachers / initialStudents / createInitialRegularLessons の見本だけにする。
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const SELF = 'noImportedMasterData.test.ts'
const srcUrl = new URL('./', import.meta.url)
const sourcePaths = (readdirSync(srcUrl, { recursive: true }) as string[]).map((path) => path.replaceAll('\\', '/')).filter((path) => path !== SELF)

describe('取り込み済み名簿データを持たない', () => {
  it('src に importedMasterData のファイルが無い', () => {
    expect(sourcePaths).toContain('App.tsx')
    expect(sourcePaths.filter((path) => /importedMasterData/i.test(path))).toEqual([])
  })

  it('src のどのソースも importedMasterData を参照しない', () => {
    const referring = sourcePaths
      .filter((path) => /\.(ts|tsx|js|mjs|json)$/.test(path))
      .filter((path) => /importedMasterData/i.test(readFileSync(new URL(path, srcUrl), 'utf8')))
    expect(referring).toEqual([])
  })
})
