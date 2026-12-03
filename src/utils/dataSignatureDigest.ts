// 未保存判定などに使う「データ署名」を作る純関数(App.tsx から切り出し)。
//
// データ署名は教室データをスライスごとに直列化した部分を区切り文字でつないだ文字列で、
// 「等しいかどうか」の比較(dataSignature !== cleanSignature など)にしか使わない。
// 中身を読む・長さを見る・分解する所は無い。
//
// 回帰防止(2026-12-03・ブラウザの Out of Memory): 以前は各部分が JSON 文字列そのもので、署名 1 本が 15〜17MB になり、
// useMemo / useState / ref と古い描画のクロージャに何世代も残って常駐ヒープの大半(約 114MB)を占め、
// 盤面を 1 回変えるたびに約 90MB のごみを出していた。各部分は JSON 文字列の要約(digestSignatureText)にして
// 署名を数百文字に保つ。JSON 文字列に戻さないこと。
//
// 3つの生成器（dataSignature / buildCurrentDataSignature / buildClassroomDataSignature）が必ず同一フォーマットに
// なるよう、部分の作り方(stringifySignaturePart)とつなぎ方(combineDataSignature)はこのモジュールに一本化する
// （ズレるとダーティ判定が壊れる・commit 14c2ebe2）。

// スライス間の区切り文字（JSON 文字列中に生で現れない制御文字 U+0001）。
export const DATA_SIGNATURE_SEPARATOR = '\u0001'

/**
 * 文字列の短い要約(暗号用途ではない・同期)。形は `長さ(36 進).ハッシュ1.ハッシュ2`。
 * ハッシュは種の違う cyrb53 型の 53bit を 2 本(合計 106bit)。等しい文字列は必ず同じ値、違う文字列が
 * 同じ値になる確率は無視できるほど小さい。charCodeAt で 1 文字ずつ見る素直なループ(8M 文字で数十 ms)。
 * 結果は英数字と '.' だけなので、区切り文字(U+0001)や stringify 失敗の印(U+0000)とは重ならない。
 */
export function digestSignatureText(text: string): string {
  let a1 = 0xdeadbeef
  let a2 = 0x41c6ce57
  let b1 = 0xdeadbeef ^ 0x9e3779b9
  let b2 = 0x41c6ce57 ^ 0x9e3779b9
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index)
    a1 = Math.imul(a1 ^ code, 2654435761)
    a2 = Math.imul(a2 ^ code, 1597334677)
    b1 = Math.imul(b1 ^ code, 2246822519)
    b2 = Math.imul(b2 ^ code, 3266489917)
  }
  return `${text.length.toString(36)}.${finishCyrb53(a1, a2).toString(36)}.${finishCyrb53(b1, b2).toString(36)}`
}

function finishCyrb53(h1In: number, h2In: number): number {
  let h1 = h1In
  let h2 = h2In
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507)
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507)
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}

// 等価関係は JSON 文字列を返していた頃と同じ: undefined・関数など stringify が文字列を返さない値は null と同じ、
// stringify が例外を投げる値(循環参照・BigInt)どうしは等しく、それ以外のどれとも違う(印 U+0000 は要約に現れない)。
export function stringifySignaturePart(value: unknown): string {
  try {
    const serialized = JSON.stringify(value)
    return digestSignatureText(typeof serialized === 'string' ? serialized : 'null')
  } catch {
    return '\u0000'
  }
}

export type DataSignatureSlices = {
  regularLessons: unknown
  students: unknown
  teachers: unknown
  specialSessions: unknown
  autoAssignRules: unknown
  pairConstraints: unknown
  classroomSettings: unknown
  managers: unknown
  groupLessons: unknown
}

// boardSignaturePart は事前に stringify 済み（メモ再利用のため）、残りは生値を受け取る。
export function combineDataSignature(boardSignaturePart: string, slices: DataSignatureSlices): string {
  return [
    boardSignaturePart,
    stringifySignaturePart(slices.regularLessons),
    stringifySignaturePart(slices.students),
    stringifySignaturePart(slices.teachers),
    stringifySignaturePart(slices.specialSessions),
    stringifySignaturePart(slices.autoAssignRules),
    stringifySignaturePart(slices.pairConstraints),
    stringifySignaturePart(slices.classroomSettings),
    stringifySignaturePart(slices.managers),
    stringifySignaturePart(slices.groupLessons),
  ].join(DATA_SIGNATURE_SEPARATOR)
}

export type BoardSharePublishSignatureInput = {
  token: string
  classroomName: string
  compactedCells: unknown
  groupClassEntries: unknown
  externalStudentIds: readonly string[]
}

// 配布用盤面の公開署名(前回公開と同じなら publish をスキップするための比較専用)。
// 大きいセル・集団の割当は JSON 文字列の要約にして、ref に何 MB も持ち続けない(2026-12-03・Out of Memory)。
// token・教室名・externalStudentIds を署名に含める構成は変えない(呼び出し元 App.tsx の ⚠️ コメント参照)。
export function buildBoardSharePublishSignature(input: BoardSharePublishSignatureInput): string {
  const cellsDigest = digestSignatureText(String(JSON.stringify(input.compactedCells)))
  const groupDigest = digestSignatureText(String(JSON.stringify(input.groupClassEntries)))
  return `${input.token}|${input.classroomName}|${cellsDigest}|${groupDigest}|${input.externalStudentIds.join(',')}`
}
