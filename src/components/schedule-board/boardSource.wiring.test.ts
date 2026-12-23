import { readdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { BOARD_SOURCE_FILES, readBoardSource, readBoardSourceFile } from './boardSource.fixture'

// 作業 7(2026-12-23): コマ表の画面から計算関数を別ファイルへ移した。配線テストの読む範囲と、層の向き(下から上を読まない)を固定する。
describe('コマ表の計算関数の引っ越し先', () => {
  const movedFiles = BOARD_SOURCE_FILES.filter((name) => name !== 'ScheduleBoardScreen.tsx')

  it('画面から移したファイルは、すべて配線テストの読む範囲(BOARD_SOURCE_FILES)に入っている', () => {
    const directory = dirname(fileURLToPath(import.meta.url))
    const moved = readdirSync(directory)
      .filter((name) => name.endsWith('.ts') && !/\.(?:test|fixture)\.ts$/u.test(name))
      .filter((name) => readBoardSourceFile(name).includes('ScheduleBoardScreen.tsx から本文を変えずに移した'))
    expect(moved.sort()).toEqual([...movedFiles].sort())
  })

  it('移した先は画面を import せず、一覧で自分より後ろ(上の層)のファイルも import しない', () => {
    movedFiles.forEach((name, index) => {
      const source = readBoardSourceFile(name)
      const upperLayers = ['ScheduleBoardScreen', ...movedFiles.slice(index).map((file) => file.replace(/\.ts$/u, ''))]
      upperLayers.forEach((upper) => expect(source, `${name} -> ${upper}`).not.toContain(`from './${upper}'`))
    })
  })

  it('週の写しや空きの控え(モジュールに 1 つだけ持つ WeakMap / Map)を二重に作らない', () => {
    const source = readBoardSource()
    ;['schoolGradeLabelCacheByBirthDateAndDateKey', 'publishWeekCloneCache', 'weekAvailabilityCache'].forEach((name) => {
      expect(source.split(`const ${name} = new `).length - 1, name).toBe(1)
    })
  })
})
