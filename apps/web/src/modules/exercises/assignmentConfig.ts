import type { Assignment } from '@visionflow/shared'

export type AssignmentConfiguration = Assignment['configuration']

export function defaultConfiguration(): AssignmentConfiguration {
  return { targetHand: 'right', repetitions: 10, sets: 2, holdSeconds: 2 }
}

export function configurationProblem(config: AssignmentConfiguration): string | null {
  const whole = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max
  if (!whole(config.repetitions, 1, 100)) return 'Số lần từ 1 đến 100.'
  if (!whole(config.sets, 1, 20)) return 'Số hiệp từ 1 đến 20.'
  if (!(config.holdSeconds >= 0 && config.holdSeconds <= 60)) return 'Thời gian giữ từ 0 đến 60 giây.'
  return null
}
