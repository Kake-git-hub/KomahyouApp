// 講師日程共有の「自分の予定」側の本体(docs/spec-schedule-pdf.md §P)。講師を選ぶ欄と、選んだ月の予定の一覧(縦にスクロール)。
// 一覧の中身は boardShareMySchedule.ts の純関数が決める(ここは並べるだけ)。下の月送りの操作バーは BoardShareScreen 側。
import type { BoardShareMyScheduleDay } from './boardShareMySchedule'

type BoardShareMySchedulePanelProps = {
  teacherNames: readonly string[]
  teacherName: string
  onTeacherNameChange: (teacherName: string) => void
  /** 選んだ月の日ごとの予定(講師未選択のときは空)。 */
  days: readonly BoardShareMyScheduleDay[]
}

export function BoardShareMySchedulePanel({ teacherNames, teacherName, onTeacherNameChange, days }: BoardShareMySchedulePanelProps) {
  return (
    <main className="board-share-my" aria-label="自分の予定">
      <label className="board-share-my-teacher">
        <span className="board-share-my-teacher-label">講師</span>
        <select value={teacherName} onChange={(event) => onTeacherNameChange(event.currentTarget.value)}>
          <option value="">選んでください</option>
          {teacherNames.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      <div className="board-share-my-list">
        {!teacherName ? (
          <div className="board-share-my-empty">講師を選んでください</div>
        ) : days.length === 0 ? (
          <div className="board-share-my-empty">この月の予定はありません</div>
        ) : days.map((day) => (
          <section className="board-share-my-day" key={day.dateKey} aria-label={day.dateLabel}>
            <h2 className="board-share-my-date">{day.dateLabel}</h2>
            {day.entries.map((entry) => entry.kind === 'group' ? (
              <div className="board-share-my-entry board-share-my-group" key={entry.key}>
                <span className="board-share-my-slot">集団</span>
                <span className="board-share-my-time">{entry.timeLabel}</span>
                <span className="board-share-my-group-subject">{entry.subject}</span>
              </div>
            ) : (
              <div className="board-share-my-entry" key={entry.key}>
                <div className="board-share-my-entry-head">
                  <span className="board-share-my-slot">{entry.slotLabel}</span>
                  <span className="board-share-my-time">{entry.timeLabel}</span>
                  <span className="board-share-my-seat">席{entry.seatNumber}</span>
                </div>
                {entry.students.map((student) => (
                  <div className={`board-share-my-student${student.isStatus ? ' board-share-my-student-status' : ''}`} key={student.key}>
                    <span className="board-share-my-student-name-row">
                      <span className="board-share-my-student-name">{student.lines.name}</span>
                      {student.lines.statusLabel ? <span className="board-share-student-status-label">{student.lines.statusLabel}</span> : null}
                      {student.dateLabel ? <span className="board-share-origin-date">{student.dateLabel}</span> : null}
                    </span>
                    <span className="board-share-my-student-detail">
                      <span className="board-share-student-marker" title={student.lines.markerLabel} aria-label={student.lines.markerLabel}>{student.lines.marker}</span>
                      <span>{student.lines.grade}</span>
                      <span>{student.lines.subject}</span>
                      {student.lines.teacherTypeLabel ? <span className="board-share-student-teacher-type">{student.lines.teacherTypeLabel}</span> : null}
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </section>
        ))}
      </div>
    </main>
  )
}
