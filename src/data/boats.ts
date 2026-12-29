import type { BoatClass, ControlKey } from '../domain/types'

export type BoatProfile = {
  id: BoatClass
  name: string
  crew: string
  hullSpeedFactor: number
  note: string
  advancedControls: ControlKey[]
}

export const BOATS: Record<BoatClass, BoatProfile> = {
  '420': {
    id: '420',
    name: 'International 420',
    crew: '2人乗り・ユース／大学セーリング',
    hullSpeedFactor: 0.96,
    note: 'チョック（くさび）を厚くすると、マスト下部の前への曲がりを抑え、メイン下部の深さを保ちます。目盛りは 0〜100 です。',
    advancedControls: ['chock', 'jibHeight', 'windwardSheet'],
  },
  '470': {
    id: '470',
    name: 'International 470',
    crew: '2人乗り・ハイパフォーマンス',
    hullSpeedFactor: 1.04,
    note: 'フォアはマストを前に引いてメインを浅くし、アフターは後ろに引いて深さを戻します。このモデルでは片側ずつ使います。',
    advancedControls: [
      'forePuller',
      'aftPuller',
      'jibLeadForeAft',
      'jibLeadInOut',
    ],
  },
}
