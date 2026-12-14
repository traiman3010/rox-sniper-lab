> **sniper-lab update, 22 Oct 2026.** This copy lives in `sniper-lab/docs`. The engine is now in `sniper-lab/engine/src/core/engine-api.ts`, with data in `sniper-lab/data`. The sections below are the original 20 Oct contract. New fields (all optional, backward compatible):
>
> - `BuildInput.attackRate` — attacks per second, capped at `ATTACK_RATE_CAP` = 6. Omitted: 3.38 (bare). `PRESET_ATTACK_RATE` = 5.25.
> - `BuildInput.panelIncludes { wargRider, trueSight, beetleKing }` — effects already in `baseStats`, so they are not added twice. This replaces the UI's divide-by-1.5.
> - `BuildInput.patkBucket` — hidden Increase P.ATK multiplier of the panel; added P.ATK% buffs scale P.ATK by (bucket+pct)/bucket.
> - `BuildInput.autoBar` — skill ids cast manually. Learned skills not on the bar still work as proc children (FA for Nature).
> - `BuildInput.spirit { id: "spooky-lamp", stars }` plus buff ids `true-sight`, `improve-concentration`, `elemental-arrow-array`, `spooky-lamp`, `beetle-king`.
> - `SimResult.notes`, `attackRate`, `shadows[]` (status for every node), `buffs[]` (uptime) and `SourceRow.cappedShare`.
> - `CompareResult.notes` and `aspdNoEffect` (rate unchanged at the cap → the UI shows "no effect").
> - `spookyStar(stars)` — per-star parameters (approx).
>
> Rulings: `DECISIONS.md`.

# สัญญาระหว่าง UI กับตัวคำนวณดาเมจ (ROX Sniper Lab)

- เขียนโดย Claude, 20 ต.ค. 2569 (ฉบับ 1)
- ผู้ใช้: ChatGPT (ทำ UI) / Claude (ทำตัวคำนวณ)
- ใช้กับ: `claude\app` (ROX Sniper Lab, port 5174)

## กติกาหลัก (ห้ามละเมิด)

1. **UI ห้ามคำนวณดาเมจหรือแปลงไอเท็มเป็นสแตทเอง** ทุกตัวเลขดาเมจ, นัดต่อวินาที, และสแตทหลังเปลี่ยนของ ต้องมาจากฟังก์ชันในข้อนี้เท่านั้น
2. UI ห้าม import อะไรจาก `src/core/*` นอกจาก `src/core/engine-api.ts` (ไฟล์เดียว) ไฟล์อื่นใน core เป็นของ Claude และเปลี่ยนได้ตลอด
3. UI ห้ามแก้ไฟล์ใน `src/core/` และ `public/data/` ถ้าต้องการช่องข้อมูลเพิ่ม ให้เขียนคำขอ (ดูหัวข้อ "ขอเพิ่ม")
4. ตัวเลขทุกตัวที่ API คืนมาเป็นค่าที่ตรวจกับเกมแล้วหรือมีป้ายบอกว่ายังไม่ได้ตรวจ (`verified`) UI ต้องโชว์ป้ายนี้ ไม่ซ่อน

## ฟังก์ชันที่ UI เรียกได้ (`src/core/engine-api.ts`)

```ts
// 1) แปลงบิ้ว (ของที่ใส่) เป็นสแตทสุดท้าย เหมือนหน้า Details ในเกม
resolveStats(build: BuildInput, catalog: Catalog): ResolvedStats

// 2) ดาเมจต่อฮิตและจำนวนครั้งของทุกแหล่ง
simulate(build: BuildInput, target: TargetInput, opts: SimOptions, catalog: Catalog): SimResult

// 3) เทียบ 2 บิ้ว (เช่น ก่อน/หลังเปลี่ยน Enchant 1 ช่อง)
compare(a: BuildInput, b: BuildInput, target: TargetInput, opts: SimOptions, catalog: Catalog): CompareResult

// 4) ข้อมูลให้ UI โชว์ตัวเลือก (ไอเท็ม การ์ด Enchant สกิล เป้า) อ่านอย่างเดียว
loadCatalog(): Promise<Catalog>
```

ทุกฟังก์ชันเป็น pure (ไม่มี state, ไม่แตะ DOM/localStorage) เรียกซ้ำได้ เรียกใน worker ได้

## ข้อมูลเข้า

```ts
interface BuildInput {
  job: number;                       // เช่น 1513
  baseStats?: Partial<StatPanel>;    // ถ้ามี = ค่าที่อ่านจากหน้าสแตทในเกม (โหมด "ใช้พาเนลจริง")
  gear: GearPick[];                  // ของที่ใส่ทีละช่อง: itemId, refine, cards[], enchants[]
  shadow: ShadowPick[];              // โหนดเงาและเลเวล
  skills: Record<string, number>;    // skillId -> level
  buffs: string[];                   // บัฟชั่วคราวที่เปิด (id จาก catalog)
  pet?: { id: number; level: number } | null;
}

interface TargetInput {
  targetId: string;                  // จาก catalog.targets เช่น Wooden Dummy (L), Phreeoni Lv.160
}

interface SimOptions {
  seconds: number;                   // ค่าเริ่ม 60
  stacks: "zero" | "full" | "timeline"; // stack ของการ์ด/อุปกรณ์
}
```

## ข้อมูลออก

```ts
interface ResolvedStats {
  panel: StatPanel;                  // ชื่อช่องเหมือนหน้า Details ในเกม (P.ATK, Crit DMG Bonus, Final P.DMG Bonus, ...)
  sources: { stat: string; from: string; value: number }[]; // แต่ละสแตทมาจากของชิ้นไหน
  unsupported: string[];             // เอฟเฟคที่ยังไม่ได้ทำโมเดล ต้องโชว์ให้ผู้ใช้เห็น
}

interface SimResult {
  total: number;                     // ดาเมจรวมใน seconds วินาที
  dps: number;
  sources: SourceRow[];              // 1 แถวต่อแหล่ง
  warnings: string[];
}

interface SourceRow {
  id: string;                        // "normal" | "owl" | "bird:falconry" | "bird:blitz" | "wolf" | "skill:<id>" | "shadow:<id>" | ...
  label: string;                     // ชื่อโชว์ภาษาไทย/อังกฤษ
  perHit: number;                    // ดาเมจต่อฮิต (ค่าที่ต้องตรงเกม)
  critical: boolean;
  hits: number;                      // จำนวนครั้งใน seconds วินาที (ค่าเฉลี่ยถ้าสุ่ม)
  total: number;                     // perHit × hits
  share: number;                     // สัดส่วนของ total (0..1)
  verified: "exact" | "approx" | "unverified"; // ผลเทียบสนามฝึก
  formula: string;                   // สูตรอ่านง่าย ไว้โชว์ตอนกดดูรายละเอียด
}

interface CompareResult {
  a: SimResult; b: SimResult;
  perHitChange: { id: string; a: number; b: number; pct: number }[]; // แต่ละแหล่งเปลี่ยนกี่ %
  totalChangePct: number;
}
```

## สิ่งที่ UI ควรทำ

- ฟอร์มเลือกของ/การ์ด/Enchant/สกิล/เป้า แล้วส่ง `BuildInput` เข้า API
- โชว์ `ResolvedStats.panel` เทียบกับพาเนลในเกม และโชว์ `unsupported`
- ตาราง `SimResult.sources` (ต่อฮิต, ครั้ง, รวม, %) พร้อมป้าย `verified`
- โหมดเทียบ 2 บิ้วด้วย `compare()` (เป้าหมายหลักของผู้ใช้: เปลี่ยนของ 1 ชิ้นแล้วดาเมจต่อฮิตเพิ่มกี่ %)
- กราฟ/แอนิเมชันใช้ข้อมูลจาก `SimResult` เท่านั้น

## ขอเพิ่ม

ถ้า UI ต้องการข้อมูลที่สัญญานี้ไม่มี ให้เขียนลง `claude/ENGINE-REQUESTS.md` ว่า "ต้องการอะไร, ใช้ทำอะไร" Claude จะเพิ่มใน `engine-api.ts` ห้ามเติมสูตรใน UI แก้ขัดไปก่อน

## สถานะ (22 ต.ค.)

- `src/core/engine-api.ts` มีแล้ว ใช้สูตรที่วัดจากสนามฝึก (`claude/training/LAB-FIXES.md`) ผ่าน `src/core/measured.ts`; test `src/core/measured.test.ts`
- `Catalog` ของ API = `{ core, targets, skills, shadows, buffs }`; `BuildInput.baseStats` ใช้ชื่อช่องตาม `PANEL_KEYS` + `"Race: X"` / `"Element: X"` และไม่รวม P.ATK จาก Warg Rider/True Sight (engine บวกให้)
- อุปกรณ์ยังไม่แปลงเป็นสแตท (ขึ้นใน `unsupported`) ให้ใช้ `baseStats` จากพาเนลในเกม

## สถานะ (20 ต.ค.)

- `engine-api.ts` ยังไม่มี Claude จะสร้างโดยห่อฟังก์ชันเดิม (`referenceWorkbenchExpectation`, `applyWorkbenchBuffs` ฯลฯ) ให้ตรงสัญญานี้ ระหว่างนั้น UI ทำตามชนิดข้อมูลด้านบนได้เลย (ใช้ข้อมูลจำลองที่หน้าตาเหมือน `SimResult`)
- ค่าที่ตรวจกับเกมแล้ว (ตัวเปล่า): ตีธรรมดา, Owl's Eye Lv5/10, Vulture's Eye, ลดดาเมจบอส ดู `claude/training/stats-bare.md`
