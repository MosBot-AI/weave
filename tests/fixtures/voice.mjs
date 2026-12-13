import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'

const times = [['八', 8], ['九', 9], ['六', 6], ['七', 7], ['五', 5]]
const actions = [
  ['只拟稿', 'draft'],
  ['别发给项目组', 'no-send'],
  ['提醒我看周报', 'remind'],
  ['只给我看', 'private'],
]
export const samples = times.flatMap(([word, hour]) =>
  actions.map(([phrase, constraint]) => ({
    text: '早' + word + '点，不，晚上' + word + '点，' + phrase + '。',
    hour: hour + 12, constraint,
  }))
)

// Optional local audio generation. Keep synthesized files outside version control.
if (import.meta.main) {
  mkdirSync('.weave/audio', { recursive: true })
  for (const [i, sample] of samples.entries()) {
    execFileSync('say', ['-v', 'Tingting', '-o', '.weave/audio/' + i + '.wav',
      '--data-format=LEI16@16000', sample.text])
  }
}
