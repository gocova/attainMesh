export const streamVersion = 'addressed-u52-v1';
export const keyEncodingVersion = 'json-utf16-v1';

export type Branch = 'under' | 'core' | 'over';
export const branches = ['under', 'core', 'over'] as const;
export interface DistributionParameters {
  fixed: { value: number };
  gaussian: { center: number; sd: number; clampZero: boolean };
  beta: { alpha: number; beta: number; lower: number; upper: number };
  lognormal: { lower: number; mean: number; sd: number };
  uniform: { lower: number; upper: number };
  router: { pUnder: number; pOver: number };
}
export type DistributionKind = keyof DistributionParameters;
type LeafKind = Exclude<DistributionKind, 'router'>;
type LeafDistribution = {
  [Kind in LeafKind]: { readonly kind: Kind; readonly parameters: Readonly<DistributionParameters[Kind]> }
}[LeafKind];
interface RouterDistribution {
  readonly kind: 'router';
  readonly parameters: Readonly<DistributionParameters['router']>;
  readonly branches: Readonly<Record<Branch, Distribution>>;
}
export type Distribution = LeafDistribution | RouterDistribution;
export type ParameterOverride = {
  [Kind in DistributionKind]: { readonly path: readonly Branch[]; readonly kind: Kind; readonly parameters: Readonly<Partial<DistributionParameters[Kind]>> }
}[DistributionKind];

export const parameterFields = {
  fixed: ['value'],
  gaussian: ['center', 'sd', 'clampZero'],
  beta: ['alpha', 'beta', 'lower', 'upper'],
  lognormal: ['lower', 'mean', 'sd'],
  uniform: ['lower', 'upper'],
  router: ['pUnder', 'pOver'],
} as const satisfies { [Kind in DistributionKind]: readonly (keyof DistributionParameters[Kind])[] };

export function defaultDistribution(kind: DistributionKind): Distribution {
  switch (kind) {
    case 'fixed': return { kind, parameters: { value: 1 } };
    case 'gaussian': return { kind, parameters: { center: 1, sd: 0.2, clampZero: true } };
    case 'beta': return { kind, parameters: { alpha: 2, beta: 2, lower: 0.6, upper: 0.9 } };
    case 'lognormal': return { kind, parameters: { lower: 1.05, mean: 0.15, sd: 0.1 } };
    case 'uniform': return { kind, parameters: { lower: 0, upper: 1 } };
    case 'router': return {
      kind, parameters: { pUnder: 0.15, pOver: 0.1 },
      branches: {
        under: defaultDistribution('beta'),
        core: { kind: 'beta', parameters: { alpha: 2, beta: 2, lower: 0.9, upper: 1.05 } },
        over: defaultDistribution('lognormal'),
      },
    };
  }
}

// Limit authored nesting to bound validation, chart size and work per route.
export const maxRoutingDepth = 4;

function boundedInterval(lower: number, upper: number) {
  if (!(lower < upper) || !Number.isFinite(upper - lower)) throw new Error('Bounds must be increasing with a finite span.');
}

export function routingBoundaries({ pUnder, pOver }: DistributionParameters['router']): readonly [number, number] {
  if (![pUnder, pOver].every(Number.isFinite) || pUnder < 0 || pOver < 0 || pUnder + pOver > 1) {
    throw new Error('Under and over shares must be nonnegative and sum to at most 1.');
  }
  return [pUnder, pUnder + pOver === 1 ? pUnder : 1 - pOver];
}

export function routeBranch([lower, upper]: readonly [number, number], u: number): Branch {
  if (!(u >= 0 && u < 1)) throw new Error('Routing uniform must be in [0, 1).');
  return u < lower ? 'under' : u < upper ? 'core' : 'over';
}

function checkFields(kind: DistributionKind, values: object, partial = false, deferred = (_field: string) => false) {
  const fields: readonly string[] | undefined = Object.hasOwn(parameterFields, kind) ? parameterFields[kind] : undefined;
  if (!fields || !values || typeof values !== 'object' || Array.isArray(values) ||
      Object.keys(values).some(key => !fields.includes(key)) ||
      fields.some(key => !deferred(key) && (!partial || Object.hasOwn(values, key)) &&
        (key === 'clampZero' ? typeof Reflect.get(values, key) !== 'boolean' : !Number.isFinite(Reflect.get(values, key))))) {
    throw new Error('Use finite numeric parameters and a boolean zero clamp.');
  }
}

/** Defer only constraints that depend on a parameter supplied by the current input row. */
export function validateDistribution(distribution: Distribution, deferred?: (path: readonly Branch[], field: string) => boolean): void {
  validateProvider(distribution, [], deferred);
}

function validateProvider(distribution: Distribution, path: readonly Branch[], deferred: Parameters<typeof validateDistribution>[1]): void {
  if (!distribution) throw new Error('A distribution is required.');
  const { kind, parameters } = distribution;
  const known = (field: string) => !deferred?.(path, field);
  const knownBounds = () => known('lower') && known('upper');
  checkFields(kind, parameters, false, field => !known(field));
  switch (distribution.kind) {
    case 'gaussian':
      if (known('sd') && distribution.parameters.sd < 0) throw new Error('Standard deviation must be nonnegative.');
      break;
    case 'beta': {
      const { alpha, beta, lower, upper } = distribution.parameters;
      if (knownBounds()) boundedInterval(lower, upper);
      if ((known('alpha') && (alpha < 1e-6 || alpha > 1e12)) || (known('beta') && (beta < 1e-6 || beta > 1e12))) {
        throw new Error('Beta shapes must be between 0.000001 and 1000000000000.');
      }
      break;
    }
    case 'uniform':
      if (knownBounds()) boundedInterval(distribution.parameters.lower, distribution.parameters.upper);
      break;
    case 'lognormal':
      if ((known('mean') && distribution.parameters.mean <= 0) || (known('sd') && distribution.parameters.sd < 0)) {
        throw new Error('Lognormal increment mean must be positive and its standard deviation nonnegative.');
      }
      if (known('sd') && known('lower') && known('mean') && distribution.parameters.sd === 0 &&
          !Number.isFinite(distribution.parameters.lower + distribution.parameters.mean)) {
        throw new Error('The constant lognormal draw must be finite.');
      }
      break;
    case 'router': {
      const { pUnder, pOver } = distribution.parameters;
      routingBoundaries({ pUnder: known('pUnder') ? pUnder : 0, pOver: known('pOver') ? pOver : 0 });
      if (path.length >= maxRoutingDepth) throw new Error('Use at most four levels of probability routing.');
      for (const branch of branches) validateProvider(distribution.branches?.[branch], [...path, branch], deferred);
    }
  }
}

export function resolveDistribution(base: Distribution, overrides: readonly ParameterOverride[] = []): Distribution {
  const pending = new Map<string, ParameterOverride>();
  for (const override of overrides) {
    if (!Array.isArray(override.path) || Array.from(override.path).some(branch => !branches.includes(branch))) {
      throw new Error('Source override paths must contain valid branch names.');
    }
    const key = override.path.join('/');
    if (pending.has(key)) throw new Error('Only one source override is allowed per distribution path.');
    checkFields(override.kind, override.parameters, true);
    pending.set(key, override);
  }
  function apply(distribution: Distribution, path: string): Distribution {
    const override = pending.get(path);
    if (override && override.kind !== distribution.kind) throw new Error('Source override must match the asset distribution kind.');
    pending.delete(path);
    const resolved = override ? { ...distribution, parameters: { ...distribution.parameters, ...override.parameters } } as Distribution : distribution;
    if (resolved.kind !== 'router') return resolved;
    const prefix = path ? path + '/' : '';
    return {
      ...resolved,
      branches: {
        under: apply(resolved.branches.under, prefix + 'under'),
        core: apply(resolved.branches.core, prefix + 'core'),
        over: apply(resolved.branches.over, prefix + 'over'),
      },
    };
  }
  validateDistribution(base);
  if (!pending.size) return base;
  const resolved = apply(base, '');
  if (pending.size) throw new Error('Source override points to a missing branch.');
  validateDistribution(resolved);
  return resolved;
}

export interface DrawIdentity {
  readonly seed: string;
  readonly binding: string;
  readonly source: string;
  readonly stream: string;
}

// This is an indexed simulation stream. It is not a cryptographic RNG.
// Encode each string tuple as JSON and feed its UTF-16 code units into two
// distinct 32-bit lanes. Each index is encoded as low and high uint32 words.
type Key = readonly [number, number];
function mix(a: number, b: number): number {
  let x = Math.imul(a ^ b, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
}
function hash(key: Key, text: string): Key {
  let [a, b] = key;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x5bd1e995);
  }
  return [a, b];
}
function streamKey(identity: DrawIdentity, path: readonly Branch[], kind: DistributionKind): Key {
  return hash([0x811c9dc5, 0x9747b28c], JSON.stringify([
    streamVersion, keyEncodingVersion, identity.seed, identity.binding, identity.source, identity.stream, path, kind,
  ]));
}
export function validateDrawIdentity(identity: DrawIdentity): void {
  if ([identity.seed, identity.binding, identity.source, identity.stream].some(value => typeof value !== 'string' || !value.length)) {
    throw new Error('A draw needs a seed, binding, source and stream identity.');
  }
}
function uniform(key: Key, index: number, subdraw: number): number {
  const [a, b] = key;
  const lo = index >>> 0;
  const hi = Math.floor(index / 0x100000000);
  const x = mix(mix(a, lo), mix(b, hi) ^ subdraw);
  const y = mix(mix(b, lo), mix(a, hi) ^ subdraw);
  // The half-step on a 52-bit lattice gives an open interval including neither endpoint.
  return ((x >>> 6) * 0x4000000 + (y >>> 6) + 0.5) / 0x10000000000000;
}
type Next = () => number;
function normal(next: Next): number {
  return Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
}

/** For validated distributions, prove a skipped row cannot fail during sampling. */
export function guaranteesFiniteDraw(distribution: Distribution): boolean {
  switch (distribution.kind) {
    case 'fixed': return true;
    case 'uniform': {
      const { lower, upper } = distribution.parameters;
      return Number.isFinite(lower + (upper - lower));
    }
    case 'gaussian': {
      const { center, sd } = distribution.parameters;
      // The minimum lattice uniform is 2^-53, so the Box–Muller magnitude is below 9.
      return Number.isFinite(Math.abs(center) + 9 * sd);
    }
    case 'lognormal': return distribution.parameters.sd === 0;
    case 'router': return branches.every(branch => guaranteesFiniteDraw(distribution.branches[branch]));
    case 'beta': return false; // Rejection can exhaust the sampler's attempt limit.
  }
}

// Marsaglia and Tsang's gamma sampler, with the shape<1 transformation.
// Log samples preserve the ratio even when both gamma variates underflow.
function logGammaSample(shape: number, next: Next): number {
  if (shape < 1) return logGammaSample(shape + 1, next) + Math.log(next()) / shape;
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (let attempt = 0; attempt < 128; attempt++) {
    const x = normal(next);
    const z = 1 + c * x;
    if (z <= 0) continue;
    const v = z ** 3;
    const u = next();
    if (u < 1 - 0.0331 * x ** 4 || Math.log(u) < x * x / 2 + d * (1 - v + Math.log(v))) {
      return Math.log(d) + Math.log(v);
    }
  }
  throw new Error('Beta sampler exceeded its rejection limit.');
}

type Sample = (world: string, index: number, visit?: (branch: Branch, depth: number) => void) => number;
function compile(distribution: Distribution, identity: DrawIdentity, path: readonly Branch[]): Sample {
  if (distribution.kind === 'fixed') {
    const { value } = distribution.parameters;
    return () => value;
  }
  const key = streamKey(identity, path, distribution.kind);
  if (distribution.kind === 'router') {
    const thresholds = routingBoundaries(distribution.parameters);
    const under = compile(distribution.branches.under, identity, [...path, 'under']);
    const core = compile(distribution.branches.core, identity, [...path, 'core']);
    const over = compile(distribution.branches.over, identity, [...path, 'over']);
    const routes = { under, core, over };
    return (world, index, visit) => {
      const branch = routeBranch(thresholds, uniform(hash(key, world), index, 0));
      visit?.(branch, path.length);
      return routes[branch](world, index, visit);
    };
  }
  const kernel = leafKernel(distribution);
  return (world, index) => {
    const worldKey = hash(key, world);
    let subdraw = 0;
    return kernel(() => uniform(worldKey, index, subdraw++));
  };
}
function leafKernel(distribution: Exclude<Distribution, { kind: 'router' | 'fixed' }>): (next: Next) => number {
  switch (distribution.kind) {
    case 'gaussian': {
      const { center, sd, clampZero } = distribution.parameters;
      return next => {
        const raw = sd === 0 ? center : center + sd * normal(next);
        if (!Number.isFinite(raw)) throw new Error('Gaussian draw is outside the finite numeric range.');
        return clampZero ? Math.max(0, raw) : raw;
      };
    }
    case 'uniform': {
      const { lower, upper } = distribution.parameters;
      return next => lower + (upper - lower) * next();
    }
    case 'beta': {
      const { lower, upper, alpha, beta } = distribution.parameters;
      return next => {
        const a = logGammaSample(alpha, next);
        const b = logGammaSample(beta, next);
        return lower + (upper - lower) / (1 + Math.exp(b - a));
      };
    }
    case 'lognormal': {
      const { lower, mean, sd } = distribution.parameters;
      if (sd === 0) return () => lower + mean;
      const logRatio = 2 * (Math.log(sd) - Math.log(mean));
      const variance = logRatio > 0 ? logRatio + Math.log1p(Math.exp(-logRatio)) : Math.log1p(Math.exp(logRatio));
      const location = Math.log(mean) - variance / 2;
      const scale = Math.sqrt(variance);
      return next => lower + Math.exp(location + scale * normal(next));
    }
  }
}

export function compileDistribution(distribution: Distribution, identity: DrawIdentity): Sample {
  validateDrawIdentity(identity);
  validateDistribution(distribution);
  const sample = compile(distribution, identity, []);
  return (world, index, visit) => {
    if (typeof world !== 'string' || !world || !Number.isSafeInteger(index) || index < 0) throw new Error('A draw needs a world ID and nonnegative safe integer index.');
    const value = sample(JSON.stringify(world), index, visit);
    if (!Number.isFinite(value)) throw new Error('Generator draw is outside the finite numeric range.');
    return value;
  };
}

function normalTail(z: number): number {
  if (z === 0) return 0.5;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + x / 2);
  // Complementary error function approximation, evaluated in Horner form.
  const coefficients = [0.17087277, -0.82215223, 1.48851587, -1.13520398, 0.27886807, -0.18628806, 0.09678418, 0.37409196, 1.00002368];
  const polynomial = coefficients.reduce((sum, coefficient) => sum * t + coefficient, 0);
  const tail = t * Math.exp(-x * x - 1.26551223 + t * polynomial) / 2;
  return z > 0 ? tail : 1 - tail;
}

export function gaussianTheory({ center, sd, clampZero }: DistributionParameters['gaussian']) {
  const quantile = (z: number) => {
    const value = center + sd * z;
    return clampZero ? Math.max(0, value) : value;
  };
  // Standard normal quantiles at 0.10, 0.50 and 0.90.
  const shape = {
    p10: quantile(-1.2815515655446004), median: quantile(0), p90: quantile(1.2815515655446004),
    support: sd === 0 ? 'one value' : clampZero ? 'zero and above' : 'all real values',
  };
  if (sd === 0) {
    const value = clampZero ? Math.max(0, center) : center;
    return { ...shape, mean: value, sd: 0, atLeastOne: Number(value >= 1), zeroMass: Number(value === 0) };
  }
  const atLeastOne = normalTail((1 - center) / sd);
  if (!clampZero) return { ...shape, mean: center, sd, atLeastOne, zeroMass: 0 };
  const z = center / sd;
  const positive = normalTail(-z);
  const zeroMass = normalTail(z);
  if (positive === 0) return { ...shape, mean: 0, sd: 0, atLeastOne, zeroMass };
  if (zeroMass === 0) return { ...shape, mean: center, sd, atLeastOne, zeroMass };
  const density = Math.exp(-z * z / 2) / Math.sqrt(2 * Math.PI);
  const normalizedMean = z * positive + density;
  const variance = (z * z + 1) * positive + z * density - normalizedMean ** 2;
  return { ...shape, mean: sd * normalizedMean, sd: sd * Math.sqrt(Math.max(0, variance)), atLeastOne, zeroMass };
}

export const previewWorldCount = 2000;
export const previewSeed = 'generator-preview-v1';

export function previewDistribution(distribution: Distribution, identity: DrawIdentity) {
  const draw = compileDistribution(distribution, identity);
  const values = new Float64Array(previewWorldCount);
  const routed: Record<Branch, number> = { under: 0, core: 0, over: 0 };
  const visit = distribution.kind === 'router' ? (branch: Branch, depth: number) => {
    if (depth === 0) routed[branch]++;
  } : undefined;
  let min = Infinity;
  let max = -Infinity;
  let mean = 0;
  let atLeastOne = 0;
  let zeros = 0;
  for (let i = 0; i < values.length; i++) {
    const value = draw(`preview:${i}`, 0, visit);
    values[i] = value;
    min = Math.min(min, value);
    max = Math.max(max, value);
    atLeastOne += Number(value >= 1);
    zeros += Number(value === 0);
  }
  const bins = Array<number>(16).fill(0);
  const scale = Math.max(Math.abs(min), Math.abs(max), 1);
  const width = max / scale - min / scale;
  for (const value of values) {
    const bin = width === 0 ? 0 : Math.min(bins.length - 1, Math.floor((value / scale - min / scale) / width * bins.length));
    bins[bin]++;
    mean += (value / scale) / values.length;
  }
  return {
    bins, min, max, mean: Math.min(max, Math.max(min, mean * scale)), first: Array.from(values.subarray(0, 5)), routed,
    atLeastOne: atLeastOne / values.length, zeroMass: zeros / values.length,
  };
}
