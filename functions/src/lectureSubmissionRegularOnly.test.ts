import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  LECTURE_SUBMISSION_REGULAR_ONLY_CONFLICT_ERROR,
  findLectureSubmissionRegularOnlyConflict,
} from './lectureSubmissionRegularOnly'

// 講習提出 POST の「通常授業のみ」と希望コマ数の排他(案A・2026-12-17 オーナー承認)。INV 対象外(入力画面の排他)。
// キャッシュされた古い提出画面は両方送ってくる。黙ってどちらかを捨てると保護者の意図と逆になりうるので 400 で拒否し、何も書かない。

describe('findLectureSubmissionRegularOnlyConflict', () => {
  it('生徒で「通常のみ」と 1 以上のコマ数が両方あれば拒否の文言を返す', () => {
    expect(findLectureSubmissionRegularOnlyConflict({ personType: 'student', regularOnly: true, subjectSlots: { 算数: 5 } }))
      .toBe(LECTURE_SUBMISSION_REGULAR_ONLY_CONFLICT_ERROR)
    expect(LECTURE_SUBMISSION_REGULAR_ONLY_CONFLICT_ERROR)
      .toBe('「通常授業のみ」と講習の希望コマ数が両方入っています。ページを読み込み直して、どちらか一方にして提出してください。')
  })

  it('「通常のみ」だけ・コマ数だけ・コマ数 0 は通す', () => {
    expect(findLectureSubmissionRegularOnlyConflict({ personType: 'student', regularOnly: true, subjectSlots: {} })).toBeNull()
    expect(findLectureSubmissionRegularOnlyConflict({ personType: 'student', regularOnly: true, subjectSlots: { 算数: 0 } })).toBeNull()
    expect(findLectureSubmissionRegularOnlyConflict({ personType: 'student', regularOnly: false, subjectSlots: { 算数: 5 } })).toBeNull()
  })

  it('講師の提出は対象外', () => {
    expect(findLectureSubmissionRegularOnlyConflict({ personType: 'teacher', regularOnly: true, subjectSlots: { 算数: 5 } })).toBeNull()
  })
})

describe('lectureSubmissionApi の POST への配線(source-scan)', () => {
  const indexTs = readFileSync(fileURLToPath(new URL('./index.ts', import.meta.url)), 'utf8')
  const start = indexTs.indexOf('export const lectureSubmissionApi = onRequest(')
  const handler = indexTs.slice(start, indexTs.indexOf('\nexport const ', start + 10))
  const post = handler.slice(handler.indexOf("if (req.method === 'POST')"))

  it('書き込み(docRef.update)より前に判定して 400 を返す', () => {
    const check = post.indexOf('findLectureSubmissionRegularOnlyConflict(')
    const reject = post.indexOf('res.status(400).json({ error: regularOnlyConflict })')
    const write = post.indexOf('await docRef.update(')
    expect(check).toBeGreaterThan(-1)
    expect(reject).toBeGreaterThan(check)
    expect(write).toBeGreaterThan(reject)
  })
})
