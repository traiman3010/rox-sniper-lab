import type { Build, Catalog, Localized, TargetSize } from "./types";
import type { CharacterPreset, CharacterReview } from "./character-profile";
import type { RuneHitScenario } from "./owned-rune-stat-model";
import type { CombatChannelEvidence } from "./combat-comparison";
import { defaultBuild, emptyDelta } from "./model";
import { natureFriendlyPlayerObservation } from "./nature-friendly";
import type { WindhawkEventScenario } from "./windhawk-events";
import type { ShadowEventScenario } from "./shadow-events";

/** Cadence and effective Crit are scenario inputs, never inferred from panel ASPD. */
export interface CharacterCombatScenario extends RuneHitScenario {
  attackRate: number;
  effectiveCritChance: number;
  targetKind: "normal" | "MVP" | "MINI" | "boss";
  nonCriticalHit?: number;
  animals: {
    falcon: boolean;
    warg: boolean;
    birdCanCrit: boolean;
    wargFollowing: boolean;
  };
  seed?: number;
  windhawk?: WindhawkEventScenario;
  shadow?: ShadowEventScenario;
}

export interface CharacterCombatSource {
  file: string;
  sha256: string;
  timestampUtc: string;
}
export interface CharacterCombatProvenance {
  characterUid: string;
  sourceSnapshotKey: string;
  panelSource: CharacterCombatSource;
  skillSource: CharacterCombatSource;
  shadowReviewSource: { file: string; sha256: string } | null;
  planIndex: number;
  preset: string;
  size: TargetSize;
  catalogBaseline: string;
  loadedCatalogVersionVerified: boolean;
  panelIncludesPermanentBonuses: true;
  /** Binding checks declarations in the review, not the bytes of source files. */
  physicalSourceRehashed: false;
  gear: CharacterPreset["gear"];
  runes: CharacterPreset["runes"];
}
export interface CharacterCombatLearnedSkill {
  skillId: number;
  level: number;
  name: Localized | null;
  levelSource: string;
  runtimeReconciled: boolean;
}
export interface CharacterCombatShadowCandidate {
  additionId: number;
  skillId: number;
  name: Localized;
  level: number;
  baseLevel: number;
  extraLevelsFromCards: number;
  cap: number;
  runtimeReconciled: boolean;
  description: Localized;
}
export type CharacterCombatResult =
  | { supported: false; reasons: string[] }
  | {
      supported: true;
      build: Build;
      provenance: CharacterCombatProvenance;
      coverage: {
        status: "partial";
        channels: CombatChannelEvidence[];
        unresolved: string[];
      };
      warnings: string[];
      learnedSkills: CharacterCombatLearnedSkill[];
      shadowCandidates: CharacterCombatShadowCandidate[];
      procCandidates: {
        basis: "client-tooltip-additive-scenario";
        falconChancePercent: number | null;
        wargChancePercent: number | null;
        natureFriendlyChancePercent: number | null;
        natureFriendlyCooldownSeconds: number | null;
        natureFriendlySelection: typeof natureFriendlyPlayerObservation;
        measured: false;
        nativeCooldownVerified: false;
      };
    };

const elements = [
  "Neutral",
  "Fire",
  "Water",
  "Wind",
  "Earth",
  "Poison",
  "Holy",
  "Shadow",
  "Ghost",
  "Undead",
];
const races = [
  "Angel",
  "Demon",
  "Formless",
  "Insect",
  "Fish",
  "Demi-Human",
  "Undead",
  "Dragon",
  "Plant",
  "Brute",
];
const normalizePath = (path: string) => path.replace(/\\/g, "/").toLowerCase();
const validSha = (sha: string) => /^[a-f0-9]{64}$/.test(sha);
const validUid = (uid: string) =>
  typeof uid === "string" &&
  /^[1-9]\d{0,19}$/.test(uid) &&
  BigInt(uid) <= 18446744073709551615n;

/**
 * Creates an isolated, partial source-panel scenario. Every permanent stat is
 * already owned by the panel; equipment/card/Enchant copies remain evidence only.
 * The generic summon formulas and additive chance candidates are not full DPS.
 */
export function characterCombatBuild(
  profile: CharacterReview,
  preset: CharacterPreset,
  catalog: Catalog,
  scenario: CharacterCombatScenario,
): CharacterCombatResult {
  try {
    if (
      !validUid(profile.characterUid) ||
      preset.characterUid !== profile.characterUid
    )
      throw Error("ฐานสแตทเป็นของคนละตัวละครหรือ UID ไม่ถูกต้อง");
    const retained = profile.presets.find(
      (p) => p.size === preset.size && p.planIndex === preset.planIndex,
    );
    if (!retained || JSON.stringify(retained) !== JSON.stringify(preset))
      throw Error(
        "ต้องใช้ preset จริงที่ตรงกับข้อมูลที่เก็บไว้; ชุดสมมติต้องแยกจากฐาน",
      );
    if (
      !profile.panelSemantics?.finalBeforeTemporaryBuffs ||
      !preset.temporaryBuffsAbsentDeclaredByUser ||
      !preset.equipmentSynchronized
    )
      throw Error(
        "ฐานต้องเป็นสแตทไฟนอลที่ยืนยันว่าไม่มีบัฟชั่วคราว และอุปกรณ์ตรงช่วงเก็บข้อมูล",
      );
    if (profile.catalogBaseline !== catalog.meta.version)
      throw Error("เวอร์ชันตารางสูตรไม่ตรงกับ baseline ของข้อมูลตัวละคร");
    const review = preset.enchantAwakeningReview;
    if (
      !review ||
      review.characterUid !== profile.characterUid ||
      review.planName !== preset.name ||
      review.planIndex !== preset.planIndex ||
      review.size !== preset.size ||
      review.source.timestampUtc !== preset.timestampUtc
    )
      throw Error(
        "ไม่พบแหล่ง snapshot ที่ผูก UID / preset / เวลาเดียวกับฐานสแตท",
      );
    const knownSource = (source: { file: string; sha256: string }) =>
      validSha(source.sha256) &&
      profile.sources.some(
        (s) =>
          normalizePath(s.file) === normalizePath(source.file) &&
          s.sha256 === source.sha256,
      );
    if (
      !knownSource(review.source) ||
      !Number.isFinite(Date.parse(preset.timestampUtc))
    )
      throw Error("แหล่ง snapshot หรือ SHA256 ของฐานไม่ตรงรายการหลักฐาน");
    const calibration = preset.percentCalibration;
    // Sniper Lab: any size with its own (or derived, labelled) multiplier model.
    if (!calibration)
      throw Error(
        "ชุดนี้ยังไม่มีตัวคูณ DEX / P.ATK ที่สอบเทียบของตัวเอง; ไม่ยืมค่าจาก Large",
      );
    if (
      calibration.referenceSource.sha256 !== review.source.sha256 ||
      normalizePath(calibration.referenceSource.file) !==
        normalizePath(review.source.file) ||
      calibration.referenceSource.timestampUtc !== preset.timestampUtc
    )
      throw Error("ตัวคูณสอบเทียบไม่ได้ผูกกับ snapshot ฐานนี้");
    const model = calibration.conditionalStatModel;
    if (
      ![model.atkBucket, model.dexBucket, model.dexAtkCoefficient].every(
        (n) => Number.isFinite(n) && n > 0,
      )
    )
      throw Error("ตัวคูณสอบเทียบไม่ถูกต้อง");
    const target = catalog.targets.find((t) => t.id === scenario.target.id);
    if (
      !target ||
      target.element !== scenario.target.element ||
      target.race !== scenario.target.race ||
      target.level !== scenario.target.level ||
      scenario.target.size !== preset.size ||
      !elements.includes(scenario.attackElement) ||
      !elements.includes(target.element) ||
      !races.includes(target.race)
    )
      throw Error("เป้าหมาย ธาตุ เผ่า หรือขนาดไม่ตรงขอบเขตของฐานนี้");
    if (
      ![
        scenario.attackRate,
        scenario.effectiveCritChance,
        scenario.targetCritReduction,
        scenario.targetFinalDamageReduction,
        scenario.target.finalPdmgRed,
      ].every(Number.isFinite) ||
      scenario.attackRate <= 0 ||
      scenario.attackRate > 100 ||
      scenario.effectiveCritChance < 0 ||
      scenario.effectiveCritChance > 100 ||
      scenario.targetCritReduction < 0 ||
      scenario.targetFinalDamageReduction < 0 ||
      scenario.target.finalPdmgRed < 0 ||
      !["normal", "MVP", "MINI", "boss"].includes(scenario.targetKind)
    )
      throw Error(
        "ต้องระบุความถี่โจมตี โอกาสคริสุทธิ และค่าลดดาเมจเป้าหมายอย่างชัดเจน",
      );
    if (
      typeof scenario.bossRule !== "boolean" ||
      !scenario.animals ||
      [
        scenario.animals.falcon,
        scenario.animals.warg,
        scenario.animals.birdCanCrit,
        scenario.animals.wargFollowing,
      ].some((v) => typeof v !== "boolean")
    )
      throw Error("ต้องระบุสถานะนก / Warg และสมมติฐานครินก");
    if (scenario.animals.warg && !scenario.animals.wargFollowing)
      throw Error("Prowling Wolf ในโมเดลนี้ใช้เฉพาะ Warg ตามตัว");
    if (
      scenario.nonCriticalHit !== undefined &&
      (!Number.isFinite(scenario.nonCriticalHit) || scenario.nonCriticalHit < 0)
    )
      throw Error("ฮิตไม่คริที่ระบุต้องเป็นค่าที่ไม่ติดลบและมีขอบเขตจำกัด");
    if (scenario.seed !== undefined && !Number.isSafeInteger(scenario.seed))
      throw Error("seed ต้องเป็นจำนวนเต็มที่อยู่ในขอบเขตปลอดภัย");
    if (new Set(preset.stats.map((s) => s.id)).size !== preset.stats.length)
      throw Error("ฐานมีสแตท ID ซ้ำ จึงเลือกค่าที่แน่นอนไม่ได้");
    const stat = (id: number) => {
      const row = preset.stats.find((s) => s.id === id);
      if (!row || !Number.isFinite(row.value))
        throw Error(`ไม่พบสแตทฐาน ${id}; ไม่แทนค่าที่หายด้วยศูนย์`);
      return row.value;
    };
    const dex = stat(5),
      patk = stat(10),
      int = stat(4);
    if ([dex, patk, int].some((n) => n < 0))
      throw Error("P.ATK / DEX / INT ต้องไม่ติดลบ");
    const effective = preset.effectiveSkills;
    if (
      !effective ||
      !knownSource(effective.source) ||
      !Number.isFinite(Date.parse(effective.timestampUtc)) ||
      new Set(effective.rows.map((r) => r.skillId)).size !==
        effective.rows.length
    )
      throw Error("ข้อมูลระดับสกิลไม่มีแหล่งอ้างอิงที่ใช้ได้ หรือมี ID ซ้ำ");
    const learnedSkills: CharacterCombatLearnedSkill[] = effective.rows.flatMap(
      (row) => {
        const skill = catalog.skills.find((s) => s.id === row.skillId);
        if (!skill) return [];
        if (
          !Number.isInteger(row.derivedLevel) ||
          row.derivedLevel < 0 ||
          row.derivedLevel > skill.maxLevel ||
          row.rawMapLevelExceedsCatalogMax
        )
          throw Error(`ระดับสกิล ${row.skillId} ยังเกินขอบเขตตาราง`);
        return [
          {
            skillId: row.skillId,
            level: row.derivedLevel,
            name: row.name,
            levelSource: row.levelSource,
            runtimeReconciled: row.runtimeReconciled,
          },
        ];
      },
    );
    const levels = Object.fromEntries(
      learnedSkills.map((s) => [String(s.skillId), s.level]),
    );
    const factor = (id: number, order: number): number | null => {
      const level = levels[String(id)] ?? 0;
      if (level === 0) return 0;
      const value = catalog.skills
        .find((s) => s.id === id)
        ?.factorsByLevel[String(level)]?.find(
          (f) => f.FactorOrder === order,
        )?.FinalFactor;
      return value !== undefined && Number.isFinite(value) ? value : null;
    };
    if (
      scenario.animals.falcon &&
      !(levels["1510122"] > 0 && levels["1510124"] > 0)
    )
      throw Error(
        "ไม่มีระดับ Falconry Mastery / Steel Crow ที่ใช้สร้างสูตรนกได้",
      );
    if (scenario.animals.warg && !(levels["1512004"] > 0))
      throw Error("ไม่มีระดับ Prowling Wolf ที่ใช้สร้างสูตร Warg ได้");
    const selected = new Set(
      Object.values(preset.shadow.selection.slots ?? {}),
    );
    const shadowCandidates: CharacterCombatShadowCandidate[] = (
      preset.shadow.derivedNodes ?? []
    )
      .filter((n) => selected.has(n.additionId))
      .map((n) => {
        if (
          !Number.isInteger(n.derivedLevel) ||
          n.derivedLevel < 0 ||
          n.derivedLevel > n.cap ||
          !n.verifiedByClientCode
        )
          throw Error(`ระดับ Shadow ${n.additionId} ไม่ผ่านการผูกข้อมูล`);
        return {
          additionId: n.additionId,
          skillId: n.skillId,
          name: structuredClone(n.name),
          level: n.derivedLevel,
          baseLevel: n.baseLevel,
          extraLevelsFromCards: n.extraLevelsFromCards,
          cap: n.cap,
          runtimeReconciled: n.runtimeReconciled,
          description: structuredClone(n.effectDescription),
        };
      });
    const shadowFactor = (id: number, order: number): number | null => {
      if (!selected.has(id)) return 0;
      const node = shadowCandidates.find((n) => n.additionId === id);
      if (
        !node ||
        !catalog.mechanics ||
        catalog.mechanics.baseline !== profile.catalogBaseline
      )
        return null;
      const entry = catalog.mechanics.shadowNodes.find((n) => n.id === id);
      if (!entry || entry.weaponId !== preset.shadow.selection.weaponId)
        return null;
      const value = entry.factorsByLevel[String(node.level)]?.find(
        (f) => f.order === order,
      )?.value;
      return value !== null && value !== undefined && Number.isFinite(value)
        ? value
        : null;
    };
    const sum = (values: (number | null)[]) =>
      values.some((v) => v === null)
        ? null
        : values.reduce<number>((a, b) => a + (b ?? 0), 0);
    // Competing basic and upgraded nodes are alternatives, never added together.
    const falconPairConflict = selected.has(15000222) && selected.has(15000224);
    const falconChancePercent = falconPairConflict
      ? null
      : sum([
          10,
          factor(1511134, 1),
          shadowFactor(15000222, 1),
          shadowFactor(15000224, 1),
        ]);
    const wargChancePercent = sum([
      2,
      factor(1511134, 2),
      scenario.animals.wargFollowing ? factor(1513012, 1) : 0,
      shadowFactor(15000233, 1),
    ]);
    const natureFriendlyChancePercent =
      (levels["1513003"] ?? 0) > 0
        ? sum([factor(1513003, 1), shadowFactor(15000258, 2)])
        : null;
    const natureReduction = shadowFactor(15000258, 1);
    const natureFriendlyCooldownSeconds =
      (levels["1513003"] ?? 0) > 0 && natureReduction !== null
        ? Math.max(0, 3 - natureReduction)
        : null;
    for (const [enabled, chance] of [
      [scenario.animals.falcon, falconChancePercent],
      [scenario.animals.warg, wargChancePercent],
    ] as const) {
      if (enabled && (chance === null || chance < 0 || chance > 100))
        throw Error(
          "โอกาสเกิดนก / Warg ยังไม่มี factor ครบหรือมี Shadow ทางเลือกขัดกัน",
        );
    }
    for (const [id, orders] of [
      [1510122, [1, 2]],
      [1510124, [1, 2]],
      [1513002, [3]],
      [1512004, [1, 2]],
    ] as const) {
      if (
        ((id === 1512004 && scenario.animals.warg) ||
          (id !== 1512004 && scenario.animals.falcon)) &&
        orders.some((o) => factor(id, o) === null)
      )
        throw Error(`สูตรสกิล ${id} มี factor ที่ยังไม่ทราบ; ไม่แทนด้วยศูนย์`);
    }
    if (
      preset.gear
        .flatMap((g) => [...g.cards, ...g.extraCards])
        .some((card) =>
          catalog.cards
            .find((c) => c.id === card.id)
            ?.effects.some((e) => e.typeId === 3),
        )
    )
      throw Error(
        "มีการ์ด IgnoreSize: สูตรขนาดและนกใน adapter นี้ยังไม่รองรับ",
      );

    const build = defaultBuild();
    build.name = `${preset.name} · ฐานจริง / สถานการณ์ทดลอง 60 วินาที`;
    build.job = preset.job ?? profile.job;
    build.stats = {
      patk,
      dex,
      int,
      atkMultiplier: model.atkBucket,
      increaseDex: (model.dexBucket - 1) * 100,
      critDamage: stat(22),
      critRate: scenario.effectiveCritChance,
      critReduction: scenario.targetCritReduction,
      finalPhysicalBonus: stat(71),
      physicalBonus: stat(301),
      physicalBonusPercent: stat(377),
      physicalReduction: 0,
      finalDamageBonus: stat(19),
      finalDamageReduction: scenario.targetFinalDamageReduction,
      elementEnhance: stat(146 + elements.indexOf(scenario.attackElement)),
      neutralEnhance: stat(146),
      sizeEnhance: stat({ Large: 120, Medium: 121, Small: 122 }[preset.size]),
      bonusElement: stat(110 + elements.indexOf(target.element)),
      bonusRace: stat(100 + races.indexOf(target.race)),
      attackRate: scenario.attackRate,
      nonCritHit: scenario.nonCriticalHit ?? 0,
    };
    build.delta = emptyDelta();
    build.targetId = target.id;
    build.targetSizeOverride = preset.size;
    build.targetReductionOverride = scenario.target.finalPdmgRed;
    build.attackElement = scenario.attackElement;
    build.bonusElementTarget = target.element;
    build.bonusRaceTarget = target.race;
    build.bossRule = scenario.bossRule;
    build.gear = Object.fromEntries(
      Object.keys(build.gear).map((slot) => [slot, 0]),
    ) as Build["gear"];
    build.cards = [];
    build.enchants = [];
    build.extraProcs = [];
    build.statSources = { cards: "included", enchants: "included" };
    build.skillLevels = levels;
    build.combat = {
      precision: false,
      precisionUptime: 0,
      precisionAttackRate: 0,
      falcon: scenario.animals.falcon,
      falconChance: falconChancePercent ?? 0,
      falconModel: "client",
      falconHit: 0,
      birdCrit: scenario.animals.birdCanCrit,
      wolf: scenario.animals.warg,
      wolfChance: wargChancePercent ?? 0,
      wolfModel: "client",
      wolfHit: 0,
      execute: false,
    };
    build.mechanics.enabled = false;
    build.mechanics.applyPanelStats = false;
    build.mechanics.includedInPanelSkillIds = learnedSkills.map(
      (s) => s.skillId,
    );
    build.mechanics.birdAvailable = scenario.animals.falcon;
    build.mechanics.wolfFollowing = scenario.animals.wargFollowing;
    build.mechanics.shadowWeaponId = preset.shadow.selection.weaponId ?? 0;
    build.mechanics.shadowNodeLevels = Object.fromEntries(
      shadowCandidates.map((n) => [String(n.additionId), n.level]),
    );
    build.lab = {
      ...build.lab,
      duration: 60,
      seed: scenario.seed ?? 20261015,
      runs: 20,
      targetKind: scenario.targetKind,
      effects: [],
      statuses: [],
      shadowEnhance: stat(153),
      applyToMeasured: false,
      enforceLoadout: true,
    };

    const channels: CombatChannelEvidence[] = [
      {
        kind: "component",
        id: "normal",
        status: "modeled",
        notes: [
          "สูตรคริจาก final panel; ความถี่โจมตีและโอกาสคริสุทธิเป็นค่าที่ระบุในสถานการณ์",
        ],
      },
      {
        kind: "component",
        id: "bird",
        status: scenario.animals.falcon ? "modeled" : "not-applicable",
        notes: [
          "สูตร Falcon/Hawk ทดลอง: nonlinear DEX/INT, higher-stat Steel Crow, generic Neutral chain; โบนัสเฉพาะนกยังไม่ครบ",
        ],
      },
      {
        kind: "component",
        id: "wolf",
        status: scenario.animals.warg ? "modeled" : "not-applicable",
        notes: [
          "Prowling Wolf ทดลอง: Warg ตามตัว, ไม่คริ, ไม่มี execute, ยังไม่ยืนยันโบนัสและ native cooldown",
        ],
      },
      {
        kind: "component",
        id: "nature-friendly",
        status: "unresolved",
        notes: [
          "ผู้ใช้ยืนยัน Nature สุ่มหนึ่งสกิลที่พร้อมใช้และคูลดาวน์แยกรายสกิล; ยังต้องผูกน้ำหนัก ระยะคูลดาวน์ และลำดับ Ace ก่อนรวมดาเมจ",
        ],
      },
      {
        kind: "component",
        id: "wolf-fang",
        status: "unresolved",
        notes: ["ยังไม่รวมสกิลหลัง Prowling Wolf ล้มเหลว และเงื่อนไขคริ"],
      },
      {
        kind: "component",
        id: "ace-tamer",
        status: "unresolved",
        notes: ["ยังไม่รวมการเกิด / หมดอายุ / ใช้ชั้นและก้อนโบนัสสัตว์"],
      },
      {
        kind: "component",
        id: "shadow-procs",
        status: "unresolved",
        notes: [
          "ยังไม่รวม Double Strafe / Focused Shot / โบนัสเฉพาะสัตว์จาก Shadow ที่เลือก",
        ],
      },
      {
        kind: "component",
        id: "timed-item-effects",
        status: "unresolved",
        notes: [
          "เอฟเฟคติดเวลาของอุปกรณ์ การ์ด และแสงรัศมียังไม่ได้เปิดอัตโนมัติ",
        ],
      },
    ];
    if (
      scenario.effectiveCritChance < 100 &&
      scenario.nonCriticalHit === undefined
    )
      channels.push({
        kind: "component",
        id: "noncritical-unresolved",
        status: "unresolved",
        notes: ["ยังไม่มีสูตร / ค่าฮิตไม่คริ; ส่วนนี้ไม่รวมในยอด modeled DPS"],
      });
    const unresolved = channels
      .filter((c) => c.status === "unresolved")
      .flatMap((c) => c.notes);
    const warnings = [
      "เป็น DPS เฉพาะส่วนที่จำลองได้จากฐานจริง ไม่ใช่ DPS ครบทุกกลไกหรือผลทดสอบในเกม",
      "สแตท final panel รวมอุปกรณ์ การ์ด สกิลถาวร และปลุกพลังแล้ว จึงไม่บวกซ้ำ",
      "โอกาส proc ใช้ผลรวม tooltip ต่อหนึ่งลูกเป็นสถานการณ์ทดลอง; ไม่มีหลักฐานว่า native cooldown เป็นศูนย์",
      "ความถี่โจมตี / โอกาสคริสุทธิที่ระบุยังไม่ใช่ผลสอบเทียบจาก ASPD หรือ Anti-Crit",
      "ค่าลด P.DMG แบบแต้มของเป้าหมายยังไม่ได้ระบุ จึงใช้ศูนย์ในสูตรทดลอง; ไม่ใช้ค่าป้องกันของตัวละครแทน",
      ...(!profile.loadedCatalogVersionVerified
        ? ["ยังไม่ยืนยันว่า runtime โหลดตารางเวอร์ชันเดียวกับ baseline"]
        : []),
      ...(effective.laterSavedPlanRecord
        ? ["ระดับสกิลมาจาก saved plan ที่เก็บภายหลัง แยกแหล่งจาก panel"]
        : []),
      ...(scenario.nonCriticalHit !== undefined
        ? [
            "ฮิตไม่คริที่ระบุผูกกับชุดและเป้าหมายนี้; ห้ามย้ายค่าคงที่ไปชุดสแตทใหม่",
          ]
        : []),
      ...(scenario.animals.birdCanCrit
        ? [
            "สิทธิ์ครินกและการใช้โอกาสคริเดียวกับธนูเป็นสมมติฐาน ยังไม่ยืนยันกับเกม",
          ]
        : []),
    ];
    return {
      supported: true,
      build,
      provenance: {
        characterUid: profile.characterUid,
        sourceSnapshotKey: `${profile.characterUid}:${review.source.sha256}:${preset.planIndex}:${preset.timestampUtc}`,
        panelSource: structuredClone(review.source),
        skillSource: {
          ...structuredClone(effective.source),
          timestampUtc: effective.timestampUtc,
        },
        shadowReviewSource: structuredClone(
          profile.sources.find((s) =>
            normalizePath(s.file).endsWith(
              "/shadow-effective-level-review-20261014.json",
            ),
          ) ?? null,
        ),
        planIndex: preset.planIndex,
        preset: preset.name,
        size: preset.size,
        catalogBaseline: profile.catalogBaseline,
        loadedCatalogVersionVerified: profile.loadedCatalogVersionVerified,
        panelIncludesPermanentBonuses: true,
        physicalSourceRehashed: false,
        gear: structuredClone(preset.gear),
        runes: structuredClone(preset.runes),
      },
      coverage: { status: "partial", channels, unresolved },
      warnings,
      learnedSkills,
      shadowCandidates,
      procCandidates: {
        basis: "client-tooltip-additive-scenario",
        falconChancePercent,
        wargChancePercent,
        natureFriendlyChancePercent,
        natureFriendlyCooldownSeconds,
        natureFriendlySelection: structuredClone(
          natureFriendlyPlayerObservation,
        ),
        measured: false,
        nativeCooldownVerified: false,
      },
    };
  } catch (error) {
    return {
      supported: false,
      reasons: [error instanceof Error ? error.message : String(error)],
    };
  }
}
