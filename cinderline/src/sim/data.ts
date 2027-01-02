import { z } from 'zod';

const positive = z.number().positive();
const amount = z.number().min(0);
const share = z.number().min(0).max(1);

const unitSchema = z.strictObject({
  name: z.string(),
  kind: z.enum(['infantry', 'vehicle', 'air']),
  squadSize: z.number().int().min(1).max(12),
  speed: z.number().positive(),
  turnRate: z.number().positive().optional(),
  sight: z.number().positive(),
  radius: z.number().positive(),
  health: z.number().positive(),
  /** Left out for units that cannot fight. */
  weapon: z.string().optional(),
  /** Rounds each soldier or vehicle carries. */
  ammo: z.number().int().positive().optional(),
  /** Tiles a vehicle can drive on a full tank; without one it burns no fuel. */
  tank: z.number().positive().optional(),
  /** Can lay sandbags and mines, repair bridges and put up garrisons. */
  builder: z.boolean().optional(),
  /** Every weapon treats it as infantry when working out damage. */
  soft: z.boolean().optional(),
  /** Drops its whole load on a target instead of shooting. */
  bomber: z.boolean().optional(),
  /** Can carry one infantry squad. */
  carrier: z.boolean().optional(),
  cost: z.strictObject({ alloy: z.number().min(0), fuel: z.number().min(0).optional() }),
  buildSeconds: z.number().positive(),
}).refine((u) => (u.weapon === undefined) === (u.ammo === undefined), { message: 'an armed unit needs ammo' })
  .refine((u) => u.kind !== 'air' || u.tank !== undefined, { message: 'an aircraft needs a tank' });

const weaponSchema = z.strictObject({
  range: z.number().positive(),
  damage: z.number().positive(),
  cooldown: z.number().positive(),
  accuracy: z.number().min(0).max(1),
  suppression: z.number().min(0),
  vsInfantry: z.number().min(0),
  vsVehicle: z.number().min(0),
  /** Damage share against aircraft; most weapons cannot touch them. */
  vsAir: z.number().min(0).default(0),
  splash: z.number().min(0),
  /** Damage each hit does to buildings, walls and bridges; above 0 it also scars the ground. */
  structure: z.number().min(0),
  /** Chance that a hit sets a forest tile alight. */
  ignite: z.number().min(0).max(1),
  /** Depot ammo one round takes to make good. */
  roundCost: z.number().positive(),
});

const destructionSchema = z.strictObject({
  structures: z.strictObject({
    building: z.number().positive(),
    wall: z.number().positive(),
    bridge: z.number().positive(),
  }),
  fire: z.strictObject({
    burnSeconds: z.number().int().positive(),
    spreadPerSecond: z.number().min(0).max(1),
    damagePerSecond: z.number().min(0),
    bleedFactor: z.number().min(1),
  }),
});

const baseSize = { hp: positive, w: z.number().int().positive(), h: z.number().int().positive() };

const economySchema = z.strictObject({
  start: z.strictObject({ alloy: amount, fuel: amount, ammo: amount }),
  hqAlloyPerSecond: amount,
  armory: z.strictObject({ ammoPerAlloy: positive, ammoPerSecond: amount, ammoCeiling: amount, alloyFloor: amount }),
  truck: z.strictObject({ loadSeconds: amount, unloadSeconds: amount, mineLoad: positive, pumpLoad: positive, cacheAmmo: positive, cacheFuel: positive }),
  supply: z.strictObject({ radius: positive, refillPerSecond: z.number().positive().max(1), fuelPerTank: positive }),
  bases: z.strictObject({
    hq: z.strictObject(baseSize),
    mine: z.strictObject({ ...baseSize, cost: amount }),
    pump: z.strictObject({ ...baseSize, cost: amount }),
    cache: z.strictObject({ ...baseSize, cost: amount }),
    pad: z.strictObject({ ...baseSize, cost: amount }),
    turret: z.strictObject({ ...baseSize, cost: amount }),
  }),
  queueLength: z.number().int().positive(),
  caps: z.strictObject({ soldiers: amount, vehicles: amount, trucks: amount, caches: amount, pads: amount, turrets: amount, aircraft: amount }),
  placeSight: positive,
  assaultRange: positive,
});

const strike = z.strictObject({
  alloy: amount, ammo: amount, delay: amount, shells: z.number().int().positive(), interval: positive, spread: amount,
  damage: positive, splash: positive, vsVehicle: amount, suppression: amount, structure: amount, ignite: share, cooldown: amount,
});

const job = { alloy: amount, seconds: positive };

const aiProfile = z.strictObject({
  thinkSeconds: positive,
  firstWaveSeconds: amount,
  waveSeconds: positive,
  firstWaveSquads: z.number().int().positive(),
  waveGrowth: z.number().int().min(0),
  guardSquads: z.number().int().min(0),
  maxSquads: z.number().int().positive(),
  drones: z.number().int().min(0),
  gunships: z.number().int().min(0),
  turrets: z.number().int().min(0),
  captors: z.number().int().min(0),
  bombers: z.number().int().min(0),
  mortar: z.boolean(),
  artillery: z.boolean(),
  tactics: z.boolean(),
});
const aiSchema = z.strictObject({ easy: aiProfile, normal: aiProfile, hard: aiProfile });
export type AiProfile = z.infer<typeof aiProfile>;
export type Level = keyof z.infer<typeof aiSchema>;
export const LEVELS: Level[] = ['easy', 'normal', 'hard'];
export function parseAi(raw: unknown): Record<Level, AiProfile> {
  return aiSchema.parse(raw);
}

const veterancySchema = z.strictObject({
  ranks: z.array(z.strictObject({ name: z.string(), damage: positive, protection: z.number().min(0).max(0.9) })).min(1),
  names: z.array(z.string().min(1).max(20)).min(1),
});
export function parseVeterancy(raw: unknown): z.infer<typeof veterancySchema> {
  return veterancySchema.parse(raw);
}

const airSchema = z.strictObject({
  boardReach: positive,
  sweep: z.strictObject({ fuel: amount, radius: positive, seconds: positive }),
});
export type AirDef = z.infer<typeof airSchema>;
export function parseAir(raw: unknown): AirDef {
  return airSchema.parse(raw);
}

const captureSchema = z.strictObject({ radius: positive, seconds: positive, fuelPerSecond: amount, towerSight: positive });
export type CaptureDef = z.infer<typeof captureSchema>;
export function parseCapture(raw: unknown): CaptureDef {
  return captureSchema.parse(raw);
}

const tacticsSchema = z.strictObject({
  vision: z.strictObject({ baseSight: positive, revealSeconds: amount }),
  engineering: z.strictObject({
    reach: positive,
    sandbags: z.strictObject(job),
    mine: z.strictObject({ ...job, cap: amount, damage: positive, splash: positive, vsVehicle: amount, suppression: amount, structure: amount, ignite: share }),
    repair: z.strictObject(job),
    garrison: z.strictObject({
      ...job, w: z.number().int().positive(), h: z.number().int().positive(), hp: positive, cover: share, range: amount, lift: amount,
      tendSeconds: positive, collapseDamage: share,
    }),
  }),
  highGround: z.strictObject({ range: amount, maxRange: amount, accuracy: amount }),
  overwatch: z.strictObject({ seconds: positive, accuracy: positive, suppression: positive }),
  strikes: z.strictObject({ mortar: strike, artillery: strike }),
  suppression: z.strictObject({ pinnedRelease: share, pinnedAccuracy: share, pinnedCooldown: positive }),
  morale: z.strictObject({
    casualty: amount, flankAngle: positive, flankDrain: amount, pinnedDrain: amount, recover: amount,
    calmSeconds: amount, hqRadius: amount, hqBonus: positive, shaken: share, shakenAccuracy: share, breaks: share, rallies: share,
  }),
  fallBack: z.strictObject({ cooldown: amount, near: positive, far: positive }),
  smoke: z.strictObject({ seconds: positive, radius: positive }),
});

const costSchema = z.number().positive().nullable();
const terrainSchema = z.strictObject({
  infantry: costSchema,
  vehicle: costSchema,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});

export const TERRAIN_IDS = ['grass', 'road', 'forest', 'water', 'bridge', 'ford', 'rubble', 'crater', 'burnt', 'sandbags'] as const;
export type TerrainId = (typeof TERRAIN_IDS)[number];

const num = z.number();
const circle = { x: num, y: num, r: num.positive() };
const rect = { x: num.int(), y: num.int(), w: num.int().positive(), h: num.int().positive() };
const line = { width: num.positive(), points: z.array(z.tuple([num, num])).min(2) };

const featureSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('hill'), ...circle, level: num.int().min(1).max(3) }),
  z.strictObject({ type: z.literal('river'), ...line }),
  z.strictObject({ type: z.literal('road'), ...line }),
  z.strictObject({ type: z.literal('bridge'), ...rect }),
  z.strictObject({ type: z.literal('ford'), ...rect }),
  z.strictObject({ type: z.literal('forest'), ...circle, density: num.min(0).max(1) }),
  z.strictObject({ type: z.literal('building'), ...rect }),
  z.strictObject({ type: z.literal('wall'), ...rect }),
  z.strictObject({ type: z.literal('rocks'), ...circle }),
]);

const mapSchema = z.strictObject({
  name: z.string(),
  width: z.number().int().min(8).max(256),
  height: z.number().int().min(8).max(256),
  seed: z.number().int(),
  features: z.array(featureSchema),
  bases: z
    .array(z.strictObject({ team: z.union([z.literal(0), z.literal(1)]), kind: z.enum(['hq', 'mine', 'pump', 'cache']), x: num.int(), y: num.int() }))
    .optional(),
  /** 3×3 patches a mine or pump can be put on. */
  deposits: z.array(z.strictObject({ kind: z.enum(['alloy', 'fuel']), x: num.int(), y: num.int() })).optional(),
  /** Places either side can take and hold. */
  points: z.array(z.strictObject({ kind: z.enum(['fuel', 'tower']), x: num.int(), y: num.int() })).optional(),
  spawns: z.array(
    z.strictObject({
      unit: z.string(),
      x: z.number(),
      y: z.number(),
      /** 0 is the player. */
      team: z.union([z.literal(0), z.literal(1)]).optional(),
      /** Seconds before an enemy squad leaves its post to attack. */
      attackAfter: z.number().min(0).optional(),
    }),
  ),
});

export type UnitDef = z.infer<typeof unitSchema>;
export type WeaponDef = z.infer<typeof weaponSchema>;
export type DestructionDef = z.infer<typeof destructionSchema>;
export type EconomyDef = z.infer<typeof economySchema>;
export type TacticsDef = z.infer<typeof tacticsSchema>;
export type BaseKind = keyof EconomyDef['bases'];
export const DEPOSIT_SIZE = 3;
export type TerrainDef = z.infer<typeof terrainSchema>;
export type TerrainTable = Record<TerrainId, TerrainDef>;
export type MapDef = z.infer<typeof mapSchema>;

export function parseUnits(raw: unknown): Record<string, UnitDef> {
  return z.record(z.string(), unitSchema).parse(raw);
}

export function parseWeapons(raw: unknown): Record<string, WeaponDef> {
  return z.record(z.string(), weaponSchema).parse(raw);
}

export function parseDestruction(raw: unknown): DestructionDef {
  return destructionSchema.parse(raw);
}

export function parseEconomy(raw: unknown): EconomyDef {
  return economySchema.parse(raw);
}

export function parseTactics(raw: unknown): TacticsDef {
  return tacticsSchema.parse(raw);
}

export function parseTerrain(raw: unknown): TerrainTable {
  return z.record(z.enum(TERRAIN_IDS), terrainSchema).parse(raw);
}

export function parseMap(raw: unknown): MapDef {
  return mapSchema.parse(raw);
}
