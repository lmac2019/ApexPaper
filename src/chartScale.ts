import type { Point } from '../shared'

// A closed session takes at most one sampling interval on the horizontal axis.
// Use the same piecewise-linear mapping for quotes, trades and pointer input.
export function chartScale(points: Point[], interval = Infinity) {
  const times = points.map((p) => p.time)
  const offsets = [0]
  for (let i = 1; i < times.length; i++)
    offsets.push(offsets[i - 1] + Math.min(interval, times[i] - times[i - 1]))
  const width = offsets.at(-1) || 1
  function map(from: number[], to: number[], value: number) {
    if (value <= from[0]) return to[0]
    if (value >= from.at(-1)!) return to.at(-1)!
    let left = 0,
      right = from.length - 1
    while (right - left > 1) {
      const mid = (left + right) >> 1
      if (from[mid] <= value) left = mid
      else right = mid
    }
    const fraction = (value - from[left]) / (from[right] - from[left])
    return to[left] + fraction * (to[right] - to[left])
  }
  return {
    ratio: (time: number) => map(times, offsets, time) / width,
    time: (ratio: number) => map(offsets, times, ratio * width),
  }
}
