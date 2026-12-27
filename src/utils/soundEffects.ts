export type SoundEffect = 'card' | 'fire' | 'water' | 'firebreak' | 'wind' | 'firestorm' | 'towerFall'

export class SoundEffects {
  private context: AudioContext | null = null
  private output: GainNode | null = null
  private noise: AudioBuffer | null = null
  private muted = false
  private readonly onError: (message: string) => void

  constructor(onError: (message: string) => void) {
    this.onError = onError
  }

  async initialize(): Promise<void> {
    try {
      if (!this.context || this.context.state === 'closed') {
        this.context = new AudioContext()
        this.output = this.context.createGain()
        this.output.gain.value = this.muted ? 0 : 0.28
        this.output.connect(this.context.destination)
        this.noise = null
      }
      if (this.context.state === 'suspended') await this.context.resume()
      if (this.context.state !== 'running') throw new Error('El navegador no permitió activar el audio.')
      this.onError('')
    } catch (error) {
      this.onError(`No se pudo activar el sonido: ${error instanceof Error ? error.message : 'error desconocido.'}`)
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    if (this.context && this.output) {
      this.output.gain.cancelScheduledValues(this.context.currentTime)
      this.output.gain.setTargetAtTime(muted ? 0 : 0.28, this.context.currentTime, 0.01)
    }
  }

  async close(): Promise<void> {
    const context = this.context
    this.context = null
    this.output = null
    this.noise = null
    if (context && context.state !== 'closed') {
      try {
        await context.close()
      } catch (error) {
        this.onError(`No se pudo cerrar el audio: ${error instanceof Error ? error.message : 'error desconocido.'}`)
      }
    }
  }

  private envelope(gain: AudioParam, start: number, duration: number, peak: number, attack: number): void {
    gain.setValueAtTime(0.0001, start)
    gain.linearRampToValueAtTime(peak, start + attack)
    gain.exponentialRampToValueAtTime(Math.max(peak * 0.55, 0.0001), start + duration * 0.55)
    gain.exponentialRampToValueAtTime(0.0001, start + duration)
  }

  private noiseLayer(context: AudioContext, output: AudioNode, start: number, duration: number,
    frequency: number, endFrequency: number, peak: number, attack: number, type: BiquadFilterType = 'bandpass'): GainNode {
    if (!this.noise) {
      this.noise = context.createBuffer(1, context.sampleRate, context.sampleRate)
      const data = this.noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    }
    const source = context.createBufferSource()
    const filter = context.createBiquadFilter()
    const gain = context.createGain()
    source.buffer = this.noise
    source.loop = true
    filter.type = type
    filter.frequency.setValueAtTime(frequency, start)
    filter.frequency.exponentialRampToValueAtTime(endFrequency, start + duration)
    filter.Q.value = type === 'bandpass' ? 0.9 : 0.7
    this.envelope(gain.gain, start, duration, peak, attack)
    source.connect(filter).connect(gain).connect(output)
    source.start(start)
    source.stop(start + duration)
    return gain
  }

  private tone(context: AudioContext, output: AudioNode, start: number, duration: number,
    frequency: number, endFrequency: number, peak: number, attack: number, type: OscillatorType = 'sine'): void {
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(frequency, start)
    oscillator.frequency.exponentialRampToValueAtTime(endFrequency, start + duration)
    this.envelope(gain.gain, start, duration, peak, attack)
    oscillator.connect(gain).connect(output)
    oscillator.start(start)
    oscillator.stop(start + duration)
  }

  private play(effect: SoundEffect): void {
    const context = this.context
    const output = this.output
    if (this.muted || !context || !output || context.state !== 'running') return
    try {
      const t = context.currentTime
      switch (effect) {
        case 'card':
          this.noiseLayer(context, output, t, 0.08, 2400, 1100, 0.28, 0.008)
          break
        case 'fire': {
          const gain = this.noiseLayer(context, output, t, 0.25, 1200, 600, 0.32, 0.012, 'lowpass')
          const modulator = context.createOscillator()
          const depth = context.createGain()
          modulator.frequency.value = 34
          depth.gain.value = 0.07
          modulator.connect(depth).connect(gain.gain)
          modulator.start(t)
          modulator.stop(t + 0.25)
          break
        }
        case 'water':
          this.noiseLayer(context, output, t, 0.35, 4300, 900, 0.32, 0.012)
          this.tone(context, output, t, 0.16, 620, 160, 0.12, 0.008)
          break
        case 'firebreak':
          this.noiseLayer(context, output, t, 0.12, 650, 200, 0.3, 0.005, 'lowpass')
          this.tone(context, output, t, 0.18, 180, 45, 0.38, 0.005, 'triangle')
          break
        case 'wind':
          this.noiseLayer(context, output, t, 0.6, 350, 1600, 0.26, 0.18)
          break
        case 'firestorm':
          this.noiseLayer(context, output, t, 0.9, 260, 850, 0.4, 0.32, 'lowpass')
          this.tone(context, output, t, 0.9, 95, 48, 0.3, 0.3, 'triangle')
          this.noiseLayer(context, output, t + 0.25, 0.5, 1300, 450, 0.16, 0.08)
          this.noiseLayer(context, output, t + 0.45, 0.45, 900, 350, 0.08, 0.08)
          break
        case 'towerFall':
          this.noiseLayer(context, output, t, 0.7, 1600, 180, 0.32, 0.035, 'lowpass')
          this.tone(context, output, t, 0.7, 130, 32, 0.42, 0.025, 'triangle')
          break
      }
    } catch (error) {
      this.onError(`No se pudo reproducir el sonido: ${error instanceof Error ? error.message : 'error desconocido.'}`)
    }
  }

  playCard(): void { this.play('card') }
  playFire(): void { this.play('fire') }
  playWater(): void { this.play('water') }
  playFirebreak(): void { this.play('firebreak') }
  playWind(): void { this.play('wind') }
  playFirestorm(): void { this.play('firestorm') }
  playTowerFall(): void { this.play('towerFall') }

  playEvents(effects: readonly SoundEffect[]): void {
    for (const effect of effects) this.play(effect)
  }
}
