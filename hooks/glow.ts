import { abs, buffer, clamp, exp, length, picture, pointers, scene, shader, smoothstep, still, values, vec4 } from 'claude-code/shader'

// A soft light that follows the cursor, and one gentle ring per click.
// The light is worked out at a quarter of the resolution (1/16 of the pixels),
// then smoothly stretched over the scene, so it stays cheap on weak GPUs.
const v = values({ r: [0, 1], g: [0, 1], b: [0, 1] })

const GLOW_RADIUS = 220
const RING_SPEED = 520
const RING_WIDTH = 22

const light = buffer({ scale: 0.25, filter: 'linear' }, p => {
  let amount = 0
  for (const ptr of pointers) {
    const d = length(p.point - ptr.at)
    const fade = clamp(1 - ptr.gone, 0, 1)
    // Glow: softer over the app, brighter on the bare backdrop.
    amount += exp(-(d * d) / (GLOW_RADIUS * GLOW_RADIUS)) * (0.22 - ptr.over * 0.12) * fade
    // Ring: only for a press, expands and is gone within a second.
    const ring = 1 - smoothstep(0, RING_WIDTH, abs(d - ptr.age * RING_SPEED))
    amount += ring * ptr.down * clamp(1 - ptr.age, 0, 1) * 0.16
  }
  return vec4(clamp(amount * (1 - still), 0, 1))
})

export default shader({
  fps: 30,
  passes: [
    light,
    picture(p => {
      const base = scene.sample(p.uv)
      const a = light.sample(p.uv).x
      return vec4(base.r + v.r * a, base.g + v.g * a, base.b + v.b * a, base.a)
    }),
  ],
})
