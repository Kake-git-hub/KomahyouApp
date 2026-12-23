// 進行中テーマ台帳の整合テスト。台帳が実装(機能フラグの scope)と食い違ったまま残るのを防ぐ。

import { describe, expect, it } from 'vitest'

import {
  DEVELOPMENT_STATUS_LEDGER,
  DEVELOPMENT_STATUS_STAGES,
  DEVELOPMENT_STATUS_STAGE_LABELS,
  DEVELOPMENT_STATUS_TEXT_LIMITS,
  DEVELOPMENT_STATUS_WHO_LABELS,
} from './developmentStatusLedger'
import { featureRolloutRegistry } from './featureRollout'

describe('進行中テーマ台帳(developmentStatusLedger)', () => {
  it('id が一意で、全項目が題名・要約・次の一手・根拠・見直し日を持つ', () => {
    const ids = DEVELOPMENT_STATUS_LEDGER.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const entry of DEVELOPMENT_STATUS_LEDGER) {
      expect(entry.id, entry.id).toMatch(/^[a-z0-9-]+$/u)
      expect(entry.title.trim().length, entry.id).toBeGreaterThan(0)
      expect(entry.summary.trim().length, entry.id).toBeGreaterThan(0)
      expect(entry.nextAction.trim().length, entry.id).toBeGreaterThan(0)
      expect(entry.references.length, entry.id).toBeGreaterThan(0)
      expect(entry.updatedOn, entry.id).toMatch(/^\d{4}-\d{2}-\d{2}$/u)
      expect(DEVELOPMENT_STATUS_STAGES, entry.id).toContain(entry.stage)
      expect(Object.keys(DEVELOPMENT_STATUS_WHO_LABELS), entry.id).toContain(entry.who)
    }
  })

  // オーナー指示(2026-10-30)「わかり易い文章で表示して」: 画面に出す 3 つの文は短く平易に保つ。
  // 経緯・決定記録・ファイル名は notes へ(画面では「くわしく」で開く)。長くなったら notes へ移す。
  it('画面に出す題名・要約・次の一手は短い(長い経緯は notes へ)', () => {
    for (const entry of DEVELOPMENT_STATUS_LEDGER) {
      expect(entry.title.length, `${entry.id} title`).toBeLessThanOrEqual(DEVELOPMENT_STATUS_TEXT_LIMITS.title)
      expect(entry.summary.length, `${entry.id} summary`).toBeLessThanOrEqual(DEVELOPMENT_STATUS_TEXT_LIMITS.summary)
      expect(entry.nextAction.length, `${entry.id} nextAction`).toBeLessThanOrEqual(DEVELOPMENT_STATUS_TEXT_LIMITS.nextAction)
    }
  })

  it('画面に出す文に社内の記号(確認リストの項目 id・仕様の節番号・バージョン)を入れない', () => {
    // 例: tp-51 / qa-ai-5 / §H / Q40 / v1.5.600 / INV-02。Issue 番号(#72)は読めるので可。
    const jargon = /\b[a-z]{1,3}(?:-[a-z]{1,3})?-\d+\b|§|\bQ\d+|\bv\d+\.\d+\.\d+|INV-\d+/u
    for (const entry of DEVELOPMENT_STATUS_LEDGER) {
      for (const [field, text] of [['title', entry.title], ['summary', entry.summary], ['nextAction', entry.nextAction]] as const) {
        expect(text, `${entry.id} ${field}`).not.toMatch(jargon)
      }
    }
  })

  it('全段階に日本語ラベルがある', () => {
    for (const stage of DEVELOPMENT_STATUS_STAGES) {
      expect(DEVELOPMENT_STATUS_STAGE_LABELS[stage].trim().length).toBeGreaterThan(0)
    }
  })

  it('紐づく機能フラグは実在し、全教室へ昇格済み(all-classrooms)のフラグを「先行中」の行に残さない', () => {
    for (const entry of DEVELOPMENT_STATUS_LEDGER) {
      for (const key of entry.featureKeys ?? []) {
        const feature = featureRolloutRegistry[key]
        expect(feature, `${entry.id}: ${key}`).toBeDefined()
        // 昇格したのに台帳が「開発用教室で先行中／確認リスト結果待ち／オーナー判断待ち」のままなら台帳の更新漏れ。
        if (entry.stage === 'development-only' || entry.stage === 'awaiting-checklist' || entry.stage === 'awaiting-owner') {
          expect(feature.scope, `${entry.id}: ${key} は昇格済み。台帳の行を消すか段階を変える`).not.toBe('all-classrooms')
        }
      }
    }
  })

  it('development-only / staging-environment のフラグはすべて台帳に載っている(先行機能の取りこぼし防止)', () => {
    const covered = new Set(DEVELOPMENT_STATUS_LEDGER.flatMap((entry) => [...(entry.featureKeys ?? [])]))
    for (const [key, feature] of Object.entries(featureRolloutRegistry)) {
      if (feature.scope === 'all-classrooms') continue
      expect(covered.has(key as never), `${key}(${feature.scope}) を台帳へ載せる`).toBe(true)
    }
  })
})

// 2026-12-04: 週単位の分割保存 段階 C(変わった所だけ送る)は開発用教室・テスト教室で先行(フラグ weeklySplitDeltaSave)。
// 段階 D(古い週の整理)は別の行の保留(段階 C が全教室へ出たあとに案を出して相談)。
describe('分割保存の段階 C と段階 D の行(2026-12-04)', () => {
  const ids = DEVELOPMENT_STATUS_LEDGER.map((entry) => entry.id)
  const capacity = DEVELOPMENT_STATUS_LEDGER.find((entry) => entry.id === 'classroom-snapshot-capacity')!
  const archive = DEVELOPMENT_STATUS_LEDGER.find((entry) => entry.id === 'snapshot-old-weeks-archive')!

  it('段階 C の行は「開発・テスト教室だけの機能」(保留の見出しより前)・次の一手はオーナーの全教室へ出す判断(ds-1 は OK・2026-12-23)', () => {
    expect(capacity.stage).toBe('development-only')
    expect(capacity.featureKeys).toEqual(['weeklySplitDeltaSave'])
    expect(capacity.who).toBe('owner')
    expect(capacity.nextAction).toMatch(/全教室へ出すかを決める/u)
    expect(capacity.nextAction).toMatch(/全教室/u)
    expect(capacity.summary).not.toMatch(/古い週/u)
    const firstOnHold = DEVELOPMENT_STATUS_LEDGER.findIndex((entry) => entry.stage === 'on-hold')
    expect(ids.indexOf('classroom-snapshot-capacity')).toBeLessThan(ids.indexOf('template-conflict-v2'))
    expect(ids.indexOf('classroom-snapshot-capacity')).toBeLessThan(firstOnHold)
  })

  it('段階 D(古い週の整理)は保留の別の行・次の一手は段階 C が全教室へ出たあと Claude が案を出して相談', () => {
    expect(archive).toBeDefined()
    expect(archive.stage).toBe('on-hold')
    expect(archive.who).toBe('claude')
    expect(archive.featureKeys ?? []).toEqual([])
    expect(archive.nextAction).toMatch(/全教室/u)
    expect(archive.nextAction).toMatch(/相談/u)
  })
})
