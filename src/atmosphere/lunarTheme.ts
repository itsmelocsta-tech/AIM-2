/** Geocentric tropical zodiac, not the user's birth sign. Offline, UTC-based.
 * Orbital elements and lunar longitude perturbations: Paul Schlyter,
 * https://stjarnhimlen.se/comp/ppcomp.html (sections 3-9).
 * Low-precision decorative ephemeris; ingress times are approximate.
 */
const rad = Math.PI / 180;
const sin = (a: number) => Math.sin(a * rad);
const cos = (a: number) => Math.cos(a * rad);
export const normalizeDegrees = (a: number) => ((a % 360) + 360) % 360;
export const SIGNS = ['Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo', 'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces'] as const;
export const PHASES = ['New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous', 'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent'] as const;
// Each sign has its own palette; four elements keep a coherent visual family.
const PALETTES = [
  [12, '#ffc0ad', '#f6d49b'], [145, '#afe2bc', '#e9d29a'],
  [265, '#d7c0ff', '#dfedff'], [190, '#abe7ef', '#dce2ff'],
  [35, '#ffd28c', '#ffb7aa'], [115, '#c8e1b0', '#e8d5aa'],
  [290, '#ebc2f5', '#d6deff'], [210, '#b3d4ff', '#c5b9ff'],
  [350, '#ffbdcc', '#f8d4a4'], [165, '#a8ddcc', '#d9d2af'],
  [245, '#c6c5ff', '#c8eeff'], [220, '#b4d7ff', '#d5bcf9'],
] as const;

function trueAnomaly(mean: number, eccentricity: number) {
  const m = normalizeDegrees(mean) * rad;
  let e = m;
  for (let i = 0; i < 6; i++) e -= (e - eccentricity * Math.sin(e) - m) / (1 - eccentricity * Math.cos(e));
  return Math.atan2(Math.sqrt(1 - eccentricity ** 2) * Math.sin(e), Math.cos(e) - eccentricity) / rad;
}

export function lunarPosition(date: Date) {
  if (!Number.isFinite(date.getTime())) throw new RangeError('Invalid lunar theme date');
  const d = (date.getTime() - Date.UTC(1999, 11, 31)) / 86400000;
  const node = 125.1228 - .0529538083 * d;
  const perigee = 318.0634 + .1643573223 * d;
  const moonMean = 115.3654 + 13.0649929509 * d;
  const sunMean = 356.047 + .9856002585 * d;
  const sunPerigee = 282.9404 + .0000470935 * d;
  const sunLongitude = normalizeDegrees(trueAnomaly(sunMean, .016709 - 1.151e-9 * d) + sunPerigee);
  const argument = trueAnomaly(moonMean, .0549) + perigee;
  const x = cos(node) * cos(argument) - sin(node) * sin(argument) * cos(5.1454);
  const y = sin(node) * cos(argument) + cos(node) * sin(argument) * cos(5.1454);
  const elongation = moonMean + perigee + node - sunMean - sunPerigee;
  const latitudeArgument = moonMean + perigee;
  const correction = -1.274 * sin(moonMean - 2 * elongation) + .658 * sin(2 * elongation)
    - .186 * sin(sunMean) - .059 * sin(2 * moonMean - 2 * elongation)
    - .057 * sin(moonMean - 2 * elongation + sunMean) + .053 * sin(moonMean + 2 * elongation)
    + .046 * sin(2 * elongation - sunMean) + .041 * sin(moonMean - sunMean)
    - .035 * sin(elongation) - .031 * sin(moonMean + sunMean)
    - .015 * sin(2 * latitudeArgument - 2 * elongation) + .011 * sin(moonMean - 4 * elongation);
  const longitude = normalizeDegrees(Math.atan2(y, x) / rad + correction);
  const phaseAngle = normalizeDegrees(longitude - sunLongitude);
  return { longitude, phaseAngle, illumination: (1 - cos(phaseAngle)) / 2 };
}

export function lunarTheme(date = new Date()) {
  const position = lunarPosition(date);
  const signIndex = Math.floor(position.longitude / 30);
  const phaseIndex = Math.floor((position.phaseAngle + 22.5) / 45) % 8;
  const [hue, accent, gold] = PALETTES[signIndex];
  return { ...position, signIndex, phaseIndex, sign: SIGNS[signIndex], phase: PHASES[phaseIndex], hue, accent, gold,
    key: `${SIGNS[signIndex]}-${phaseIndex}` };
}

/** A bounded, static branching fractal image. Changes with both phase and sign. */
export function lunarFractalImage(sign: number, phase: number) {
  const paths: string[] = [];
  function branch(x: number, y: number, length: number, angle: number, depth: number) {
    const nx = x + cos(angle) * length, ny = y + sin(angle) * length;
    paths.push(`M${x.toFixed(1)},${y.toFixed(1)}L${nx.toFixed(1)},${ny.toFixed(1)}`);
    if (depth > 0) {
      branch(nx, ny, length * .62, angle + 25 + phase * 3, depth - 1);
      branch(nx, ny, length * .62, angle - 25 - phase * 3, depth - 1);
    }
  }
  const arms = 7 + phase;
  for (let i = 0; i < arms; i++) branch(720, 440, 160, i * 360 / arms + sign * 7, 4);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 900"><g fill="none" stroke="${PALETTES[sign][1]}" stroke-width="1.2" opacity=".6"><path d="${paths.join('')}"/><circle cx="720" cy="440" r="${95 + phase * 12}"/><circle cx="720" cy="440" r="${200 + phase * 9}"/></g></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}
