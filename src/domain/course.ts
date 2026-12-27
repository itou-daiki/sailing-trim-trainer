export const WIND_ANGLE = { min: 40, max: 150 }
export const WIND_SPEED = { min: 4, max: 18 }

export function courseName(angle: number) {
  if (angle < 66) return 'クローズ'
  if (angle < 112) return 'ビームリーチ'
  return 'ブロードリーチ'
}
