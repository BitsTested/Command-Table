import { cueNotes, renderTavern, type SoundCue } from './score';
export interface AudioSettings { music: number; effects: number; muted: boolean }
/** One audio graph per mounted app; starts only in a user gesture. */
export class TableAudio {
  private context: AudioContext;
  private master: GainNode;
  private music: GainNode;
  private effects: GainNode;
  private source?: AudioBufferSourceNode;
  private lastCue = 0;
  constructor() {
    this.context = new AudioContext({ latencyHint: 'interactive' });
    this.master = this.context.createGain(); this.master.gain.value = 0;
    this.music = this.context.createGain(); this.effects = this.context.createGain();
    const filter = this.context.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 2800;
    const compressor = this.context.createDynamicsCompressor(); compressor.threshold.value = -16; compressor.ratio.value = 3;
    this.music.connect(filter); filter.connect(this.master); this.effects.connect(this.master);
    this.master.connect(compressor); compressor.connect(this.context.destination);
  }
  async start(settings: AudioSettings) {
    // resume is invoked before awaiting anything to retain mobile user activation.
    const resumed = this.context.resume();
    if (!this.source) {
      const channels = renderTavern();
      const buffer = this.context.createBuffer(2, channels[0].length, 22050);
      channels.forEach((channel, i) => buffer.getChannelData(i).set(channel));
      this.source = this.context.createBufferSource(); this.source.buffer = buffer; this.source.loop = true;
      this.source.connect(this.music); this.source.start();
    }
    this.set(settings); await resumed;
    if (this.context.state !== 'running') throw new Error('Tap Enable audio again to allow playback.');
  }
  set(settings: AudioSettings, duck = false) {
    const t = this.context.currentTime;
    this.master.gain.setTargetAtTime(settings.muted ? 0 : .75, t, .03);
    this.music.gain.setTargetAtTime(settings.music ** 2 * (duck ? .06 : 1), t, .08);
    this.effects.gain.setTargetAtTime(settings.effects ** 2 * (duck ? 0 : 1), t, .03);
  }
  cue(kind: SoundCue) {
    if (this.context.state !== 'running' || this.context.currentTime - this.lastCue < .12) return;
    this.lastCue = this.context.currentTime;
    cueNotes(kind).forEach((midi, i) => {
      const when = this.context.currentTime + i * .075;
      const oscillator = this.context.createOscillator(), gain = this.context.createGain();
      oscillator.type = 'triangle'; oscillator.frequency.value = 440 * 2 ** ((midi - 69) / 12);
      gain.gain.setValueAtTime(0, when); gain.gain.linearRampToValueAtTime(.16, when + .008); gain.gain.exponentialRampToValueAtTime(.0001, when + .3);
      oscillator.connect(gain); gain.connect(this.effects); oscillator.start(when); oscillator.stop(when + .32);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    });
  }
  async suspend() { if (this.context.state === 'running') await this.context.suspend(); }
  async resume() { if (this.context.state === 'suspended') await this.context.resume(); }
  async close() { this.source?.stop(); this.source?.disconnect(); await this.context.close(); }
}
