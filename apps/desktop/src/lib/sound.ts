/**
 * Subtle synthesized dark-fantasy bronze chime using Web Audio API (no external audio assets).
 */
export function playAlertChime(severity: 'info' | 'warning' | 'critical' | 'profit' = 'info'): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const freqs =
      severity === 'critical'
        ? [330, 261.63, 196]
        : severity === 'profit'
          ? [523.25, 659.25, 783.99]
          : [440, 554.37];

    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);

      gain.gain.setValueAtTime(0.001, now + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.09 + 0.35);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.38);
    });

    setTimeout(() => {
      void ctx.close();
    }, 900);
  } catch {
    // ignore audio autoplay restrictions
  }
}
