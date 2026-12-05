const MAX_FFT_SAMPLES = 65_536;

function fftGrid(time: Float64Array) {
  if (time.length < 2) throw new Error('Fourier requires at least two transient samples');
  let distinct = 1;
  for (let i = 0; i < time.length; i++) {
    if (!Number.isFinite(time[i]) || (i > 0 && time[i] < time[i - 1])) {
      throw new Error('Fourier requires finite, nondecreasing time');
    }
    if (i > 0 && time[i] > time[i - 1]) distinct++;
  }
  const start = time[0];
  const span = time[time.length - 1] - start;
  const n = Math.min(MAX_FFT_SAMPLES, 2 ** Math.ceil(Math.log2(Math.max(2, distinct - 1))));
  if (!(span > 0) || !Number.isFinite(span) || !Number.isFinite(n / span)) {
    throw new Error('Fourier requires a finite, positive time span');
  }
  return { start, span, n };
}

export function fftNyquist(time: Float64Array): number {
  const { n, span } = fftGrid(time);
  return n / 2 / span;
}

/** One-sided peak amplitudes on the uniform grid [time[0], time[last]). */
export function fftMagnitude(time: Float64Array, values: Float64Array) {
  if (time.length !== values.length || !values.every(Number.isFinite)) throw new Error('Fourier requires paired, finite transient samples');
  const { start, span, n } = fftGrid(time);

  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const lastAtTime = (index: number) => {
    while (index + 1 < time.length && time[index] === time[index + 1]) index++;
    return index;
  };
  let lo = lastAtTime(0), hi = lastAtTime(lo + 1);
  for (let i = 0; i < n; i++) {
    const t = start + span * (i / n);
    while (t > time[hi] && hi < time.length - 1) {
      lo = hi;
      hi = lastAtTime(hi + 1);
    }
    const fraction = (t - time[lo]) / (time[hi] - time[lo]);
    re[i] = values[lo] * (1 - fraction) + values[hi] * fraction;
  }

  // Bit reversal followed by iterative radix-2 Cooley–Tukey butterflies.
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let width = 2; width <= n; width *= 2) {
    const half = width / 2;
    for (let k = 0; k < half; k++) {
      const angle = -2 * Math.PI * k / width;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      for (let i = k; i < n; i += width) {
        const j = i + half;
        const r = re[j] * cos - im[j] * sin, m = re[j] * sin + im[j] * cos;
        re[j] = re[i] - r;
        im[j] = im[i] - m;
        re[i] += r;
        im[i] += m;
      }
    }
  }

  const frequency = new Float64Array(n / 2 + 1);
  const magnitude = new Float64Array(frequency.length);
  for (let k = 0; k < frequency.length; k++) {
    frequency[k] = k / span;
    const scale = k === 0 || k === n / 2 ? 1 : 2;
    magnitude[k] = Math.hypot(re[k] / n, im[k] / n) * scale;
  }
  return { frequency, magnitude };
}
