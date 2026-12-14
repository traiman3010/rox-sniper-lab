import type { Build, Catalog } from "./types";
import type { ExpectedDamage, WorkbenchSettings } from "./large-workbench";
import {
  referenceBirdRaw,
  referenceAceProfile,
  referenceDamageIncrease,
  referenceFactor,
  referencePacketHit,
  referenceShadow,
  referenceShadowAttack,
} from "./workbench-reference";

// Distributions are exact for each refresh/consume transition. Nature child
// readiness and distinct status families use a documented mean-field coupling.
// No random seeds or re-sampled results; no fixed average Ace stack input.
type Distribution = Map<number, number>;
const HZ = 40;
function expire(d: Distribution, tick: number, cap: number): Distribution {
  const next: Distribution = new Map();
  for (const [key, mass] of d) {
    const state = key && Math.floor(key / (cap + 1)) > tick ? key : 0;
    next.set(state, (next.get(state) ?? 0) + mass);
  }
  return next;
}
function levels(d: Distribution, cap: number) {
  const out = Array<number>(cap + 1).fill(0);
  for (const [key, mass] of d) out[key % (cap + 1)] += mass;
  return out;
}
function put(d: Distribution, key: number, mass: number) {
  if (mass > 1e-16) d.set(key, (d.get(key) ?? 0) + mass);
}
function gain(key: number, tick: number, cap: number, duration: number) {
  return (
    (tick + Math.round(duration * HZ)) * (cap + 1) +
    Math.min(cap, (key % (cap + 1)) + 1)
  );
}
function refresh(
  d: Distribution,
  probability: number,
  tick: number,
  cap: number,
  duration: number,
) {
  const next: Distribution = new Map();
  for (const [key, mass] of d) {
    put(next, key, mass * (1 - probability));
    put(next, gain(key, tick, cap, duration), mass * probability);
  }
  return next;
}

export function referenceWorkbenchExpectation(
  build: Build,
  catalog: Catalog,
  settings: WorkbenchSettings,
  finalCritPanel: number,
  pveMultiplier = 1,
  buffsActive = false,
  // Optional observer for the timeline view; it never changes the result.
  onEmit?: (time: number, id: string, count: number, damage: number) => void,
): ExpectedDamage {
  if (
    ![
      settings.attackRate,
      settings.falconChance,
      settings.natureChance,
      settings.wolfChance,
      settings.natureCooldown,
      ...settings.natureWeights,
    ].every(Number.isFinite) ||
    settings.attackRate <= 0 ||
    settings.attackRate > 20 ||
    [settings.falconChance, settings.natureChance, settings.wolfChance].some(
      (p) => p < 0 || p > 100,
    ) ||
    settings.natureCooldown < 0 ||
    settings.natureCooldown > 120 ||
    settings.natureWeights.some((w) => w <= 0 || w > 100)
  )
    throw Error("เงื่อนไข proc อยู่นอกขอบเขต");
  const pen = build.mechanics.finalPhysicalPenetration ?? 0;
  const canBeastCrit = finalCritPanel > pen;
  const birdCrit =
    canBeastCrit &&
    build.combat.birdCrit &&
    (build.skillLevels["1513002"] ?? 0) > 0;
  const wolfCrit = canBeastCrit && (build.skillLevels["1513004"] ?? 0) > 0;
  if (settings.wolfEnabled && !wolfCrit)
    throw Error(
      "สาขา Warg ไม่คริต้องมีสูตร DEF/PEN เพิ่มเติม; ฉาก Large นี้รองรับหมาที่มีสิทธิ์คริจาก Wolf Fang",
    );
  const damageIncrease = referenceDamageIncrease(
    build,
    catalog,
    settings,
    buffsActive,
  );
  const independent = pveMultiplier / (1 + damageIncrease);
  const array =
    buffsActive && settings.array
      ? settings.buffMode === "active"
        ? referenceFactor(build, catalog, 1513011, 1) / 100
        : 0.07
      : 0;
  const { cap, perStack: aceBonus } = referenceAceProfile(build);
  if (!Number.isInteger(cap) || cap < 1 || cap > 12)
    throw Error("เพดาน Ace ไม่ถูกต้อง");
  const ds = settings.shadowEnabled
    ? referenceShadowAttack(build, catalog, [15000217, 15000219], 1500121)
    : null;
  const focus = settings.shadowEnabled
    ? referenceShadowAttack(build, catalog, [15000221, 15000223], 1510133)
    : null;
  const dsReduction =
    ds?.nodeId === 15000219 ? referenceShadow(build, catalog, 15000219, 3) : 0;
  const markBonus = (catalog.mechanics?.skills.find((s) => s.id === 1510133)
    ?.model?.markPercent ?? 8) as number;
  const wolfChance = settings.wolfEnabled ? settings.wolfChance / 100 : 0;
  const biteChance =
    settings.wolfEnabled && (build.skillLevels["1513004"] ?? 0) > 0
      ? ((1 - wolfChance) * referenceFactor(build, catalog, 1513004, 2)) / 100
      : 0;
  const falcon = settings.falconChance / 100;
  const nature = settings.natureEnabled ? settings.natureChance / 100 : 0;

  interface Channel {
    id: string;
    label: string;
    raw: number;
    beast: boolean;
    neutral?: boolean;
    critical: boolean;
    formula: string;
    independent?: number;
  }
  const channels: Channel[] = [
    {
      id: "normal",
      label: "โจมตีธรรมดา · คริ",
      raw: build.stats.patk,
      beast: false,
      critical: true,
      formula:
        "floor(P.ATK × Crit + flat P.DMG) × วงตัวคูณตามชีต; Focused + True Sight/Spooky อยู่ในวงเดียวกัน",
    },
    {
      id: "owl",
      label: "Owl’s Eye",
      raw: Math.floor(
        (build.stats.patk * referenceFactor(build, catalog, 1500123, 1)) / 100,
      ),
      beast: false,
      neutral: true,
      critical: canBeastCrit,
      formula:
        "P.ATK × 300% × ตัวคูณคริเมื่อมีสิทธิ์; พร้อมนัดแรกหลังพัก แล้วรอ 8 วิ/ฮิตถัดไป",
    },
    {
      id: "bird",
      label: "Falconry Mastery",
      raw: referenceBirdRaw(build, catalog, 1510122),
      beast: true,
      critical: birdCrit,
      // In-game Wild Awakening II tooltip (checked 2026-10-20): "Increases
      // damage dealt by Falconry Mastery by 104%" with no PvP-only clause, so
      // it applies in PvE even though Arang's PvE AL8 omits it.
      independent:
        1 +
        (referenceShadow(build, catalog, 15000226, 1) +
          referenceShadow(build, catalog, 15000228, 1)) /
          100,
      formula:
        "Output!U8/AL8: Steel Crow = 80 + 2MAX(DEX,INT); ฐาน Hawk × 2 + F49/F51 แล้วปัดลง; คิด Crit และ Ace ตามวงชีต × (1 + Wild Awakening II) ตามคำอธิบายในเกม",
    },
  ];
  if (settings.wolfEnabled)
    channels.push(
      {
        id: "wolf",
        label: "Prowling Wolf · คริ",
        raw: Math.floor(
          (build.stats.patk * referenceFactor(build, catalog, 1512004, 1)) /
            100,
        ),
        beast: true,
        critical: wolfCrit,
        formula:
          "P.ATK × coefficient Prowling Wolf × Crit × วง Neutral × Ace; HP เป้าหมายมาตรฐานไม่เข้า execute",
      },
      {
        id: "wolf:bite",
        label: "Wolf Fang → Warg Bite · คริ",
        raw: Math.floor(
          (build.stats.patk * referenceFactor(build, catalog, 1512003, 1)) /
            100,
        ),
        beast: true,
        critical: wolfCrit,
        formula:
          "ยิงไม่ติด Prowling Wolf จึงมีโอกาส Wolf Fang เรียก Bite; ไม่ใช้ CD แบบกดเอง ไม่รวม Bleed ที่ใช้กับบอสไม่ได้",
      },
    );
  if (nature > 0)
    for (const [id, label, skill] of [
      ["nature:blitz", "Nature · Blitz Beat", 1510123],
      ["nature:assault", "Nature · Falcon Assault", 1511121],
      ["nature:boomerang", "Nature · Hawk Boomerang", 1513001],
    ] as const)
      channels.push({
        id,
        label,
        raw: referenceBirdRaw(build, catalog, skill),
        beast: true,
        critical: birdCrit,
        formula:
          id === "nature:boomerang"
            ? "Output!U14/AL14: ฐาน Hawk × 8 ต่อฮิต × Crit และ (1 + BeastDMG) รวม Ace ก่อนใช้หมด; จำนวนฮิตตามชั้นที่ใช้ ต้องมีอย่างน้อย1ชั้น"
            : "ฐาน Hawk ตามสกิล × Crit × Ace ก่อนฮิต แล้วสะสม1ชั้น; Nature ไม่รับโบนัสกดเอง30%",
      });
  if (ds)
    channels.push({
      id: "shadow:double-strafe",
      label: `Shadow · Double Strafe Lv.${ds.level}`,
      raw: ds.raw,
      beast: false,
      critical: true,
      formula:
        "coefficient/flat ตาม Lv. ที่ Shadow เรียก; หนึ่งยอดรวมสองลูก คริครั้งเดียว; ลด Target Final P.DMG RED หลังฮิต 6 วิ",
    });
  if (focus)
    channels.push({
      id: "shadow:focused-shot",
      label: `Shadow · Focused Shot Lv.${focus.level}`,
      raw: focus.raw,
      beast: false,
      critical: true,
      formula:
        "coefficient/flat ตาม Lv. ที่ Shadow เรียก; หลังฮิตเพิ่มเครื่องหมาย สูงสุด5ชั้น/ชั้นละ8% นาน10วิ ติดซ้ำรีเฟรชทุกชั้น",
    });
  if (buffsActive && settings.spooky)
    channels.push({
      id: "spooky",
      label: "Spooky Lamp · วง6วิ ตามชีต",
      // Output!U16 combines six ticks before AL16 adds the flat pool once.
      raw:
        Math.floor(
          build.stats.patk * ((settings.spookyLevel ?? 5) < 1 ? 20 : 40),
        ) * 6,
      beast: false,
      critical: canBeastCrit,
      formula:
        "Output!U16/AL16/AN4: รวมฐานวง6วิก่อนบวก flat ตามสูตรชีต; ระดับ0ใช้20×P.ATK ระดับ1–5ใช้40×P.ATK ต่อรอบ แล้ว×6; เฉลี่ย1.5วง/60วิจาก1วง/40วิ ไม่สร้างprocเพิ่ม",
    });

  const cooldown = settings.precisionCooldown ?? 40;
  const precisionRate = settings.precisionAttackRate ?? 1;
  if (
    buffsActive &&
    settings.precision &&
    (!Number.isFinite(cooldown) ||
      cooldown < 10 ||
      cooldown > 300 ||
      !Number.isFinite(precisionRate) ||
      precisionRate <= 0 ||
      precisionRate > 20)
  )
    throw Error("ความถี่ Precision ไม่ถูกต้อง");
  const windows: [number, number][] = [];
  if (buffsActive && settings.precision) {
    for (let t = 0; t < 60; t += cooldown)
      windows.push([t, Math.min(60, t + 10)]);
    channels.push({
      id: "precision",
      label: "Precision Shot · ต่อลูก",
      raw: Math.floor(
        (build.stats.patk * referenceFactor(build, catalog, 1512009, 2)) / 100,
      ),
      beast: false,
      critical: true,
      formula:
        "P.ATK × coefficient ต่อดอก × Crit + flat; 3ดอก/ชุด แทนช่วงยิงปกติ ไม่สร้างนก/หมา/Shadow/Owl เพิ่ม",
    });
  }
  const precisionSeconds = windows.reduce((n, [a, b]) => n + b - a, 0);
  const events: { time: number; precision: boolean }[] = [];
  for (let i = 0; i / settings.attackRate < 60 - 1e-9; i++) {
    const time = i / settings.attackRate;
    if (!windows.some(([a, b]) => time >= a - 1e-9 && time < b - 1e-9))
      events.push({ time, precision: false });
  }
  for (const [a, b] of windows)
    for (let i = 0; a + i / precisionRate < b - 1e-9; i++)
      events.push({ time: a + i / precisionRate, precision: true });
  events.sort((a, b) => a.time - b.time);
  const rows = new Map(
    channels.map((c) => [
      c.id,
      {
        id: c.id,
        label: c.label,
        hit: 0,
        count: 0,
        damage: 0,
        formula: c.formula,
      },
    ]),
  );
  const byId = new Map(channels.map((c) => [c.id, c]));
  let ace: Distribution = new Map([[0, 1]]),
    marks: Distribution = new Map([[0, 1]]),
    debuff: Distribution = new Map([[0, 1]]);
  const ready = [1, 1, 1],
    releases: { tick: number; child: number; mass: number }[] = [];
  let nextOwl = 0,
    natureAttempts = 0,
    natureCasts = 0,
    aceSum = 0,
    markSum = 0,
    normalEvents = 0,
    boomerangCasts = 0;
  const hitCache = new Map<string, number>();
  let emitTime = 0;
  let markLevels = levels(marks, 5),
    debuffLevels = levels(debuff, 1);
  const emit = (id: string, count: number, stacks = 0) => {
    if (count <= 0) return;
    const c = byId.get(id);
    if (!c) return;
    const m = c.beast ? [1] : markLevels,
      d = debuffLevels;
    let hit = 0;
    for (let j = 0; j < m.length; j++)
      if (m[j] > 0)
        for (let k = 0; k < d.length; k++)
          if (d[k] > 0) {
            const key = `${id}/${j}/${k}/${stacks}`;
            let h = hitCache.get(key);
            if (h === undefined) {
              h = referencePacketHit(build, catalog, {
                raw: c.raw,
                beast: c.beast,
                neutral: c.neutral,
                critical: c.critical,
                damageIncrease,
                focused: (j * markBonus) / 100,
                array,
                reductionPoints: k * dsReduction,
                beastBonus: stacks * aceBonus,
                independentMultiplier: independent * (c.independent ?? 1),
              });
              hitCache.set(key, h);
            }
            hit += m[j] * d[k] * h;
          }
    const row = rows.get(id)!;
    row.count += count;
    row.damage += hit * count;
    onEmit?.(emitTime, id, count, hit * count);
  };
  for (const event of events) {
    const tick = Math.round(event.time * HZ);
    emitTime = event.time;
    ace = expire(ace, tick, cap);
    marks = expire(marks, tick, 5);
    debuff = expire(debuff, tick, 1);
    markLevels = levels(marks, 5);
    debuffLevels = levels(debuff, 1);
    for (let i = releases.length - 1; i >= 0; i--)
      if (releases[i].tick <= tick) {
        const r = releases.splice(i, 1)[0];
        ready[r.child] = Math.min(1, ready[r.child] + r.mass);
      }
    // Integrate the source's 40-second average independently of Precision
    // replacing normal windows. Effect-state weighting is still approximate.
    if (buffsActive && settings.spooky) emit("spooky", 1.5 / events.length);
    if (event.precision) {
      emit("precision", 3);
      continue;
    }
    normalEvents++;
    aceSum += levels(ace, cap).reduce((n, p, i) => n + p * i, 0);
    markSum += levels(marks, 5).reduce((n, p, i) => n + p * i, 0);
    emit("normal", 1);
    if (event.time + 1e-9 >= nextOwl) {
      emit("owl", 1);
      nextOwl = event.time + 8;
    }
    if (ds) {
      emit("shadow:double-strafe", ds.chance);
      if (dsReduction > 0) {
        debuff = refresh(debuff, ds.chance, tick, 1, 6);
        debuffLevels = levels(debuff, 1);
      }
    }
    if (focus) {
      emit("shadow:focused-shot", focus.chance);
      marks = refresh(marks, focus.chance, tick, 5, 10);
      markLevels = levels(marks, 5);
    }
    if (settings.wolfEnabled) {
      // Damage depends on stack count, not the distinct expiry keys. Collapse
      // for hit evaluation while retaining every expiry state for transitions.
      for (const [stacks, mass] of levels(ace, cap).entries()) {
        emit("wolf", mass * wolfChance, stacks);
        emit("wolf:bite", mass * biteChance, stacks);
      }
      ace = refresh(ace, wolfChance + biteChance, tick, cap, 7);
    }
    natureAttempts += (1 - falcon) * nature;
    const next: Distribution = new Map(),
      casts = [0, 0, 0];
    const selections: number[][] = [];
    for (const [stacks, mass] of levels(ace, cap).entries()) {
      emit("bird", mass * falcon, stacks);
      const r = [ready[0], ready[1], stacks > 0 ? ready[2] : 0];
      const sum = r.reduce((n, p, i) => n + p * settings.natureWeights[i], 0);
      const usable = 1 - r.reduce((n, p) => n * (1 - p), 1);
      selections[stacks] = [0, 0, 0];
      if (sum > 0)
        for (let child = 0; child < 3; child++) {
          const p = Math.min(
            r[child],
            ((1 - falcon) *
              nature *
              usable *
              r[child] *
              settings.natureWeights[child]) /
              sum,
          );
          selections[stacks][child] = p;
          if (!p) continue;
          casts[child] += mass * p;
          const id = ["nature:blitz", "nature:assault", "nature:boomerang"][
            child
          ];
          emit(id, mass * p * (child === 2 ? stacks : 1), stacks);
          if (child === 2) boomerangCasts += mass * p;
        }
    }
    for (const [key, mass] of ace) {
      const probabilities = selections[key % (cap + 1)];
      const used = probabilities.reduce((n, p) => n + p, 0);
      put(
        next,
        gain(key, tick, cap, 7),
        mass * (falcon + probabilities[0] + probabilities[1]),
      );
      put(next, 0, mass * probabilities[2]);
      put(next, key, mass * Math.max(0, 1 - falcon - used));
    }
    ace = next;
    for (let i = 0; i < 3; i++) {
      natureCasts += casts[i];
      if (settings.natureCooldown > 0 && casts[i] > 0) {
        ready[i] = Math.max(0, ready[i] - casts[i]);
        releases.push({
          tick: tick + Math.ceil(settings.natureCooldown * HZ),
          child: i,
          mass: casts[i],
        });
      }
    }
  }
  for (const row of rows.values())
    row.hit = row.count > 0 ? row.damage / row.count : 0;
  return {
    rows: [...rows.values()],
    total: [...rows.values()].reduce((n, r) => n + r.damage, 0),
    natureAttempts,
    natureCasts,
    precisionSeconds,
    reference: {
      meanAceStacks: normalEvents ? aceSum / normalEvents : 0,
      aceCap: cap,
      meanFocusedStacks: normalEvents ? markSum / normalEvents : 0,
      boomerangCasts,
      timing:
        "สะสมชั้นหลังฮิต; เรียง Shadow → Warg → Falcon/Nature ต่อการยิง; ความพร้อม Nature และสถานะแต่ละกลุ่มเป็นค่าเฉลี่ยโดยประมาณ",
    },
  };
}
