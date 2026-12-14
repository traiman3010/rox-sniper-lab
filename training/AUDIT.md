# AUDIT — ข้อมูลในเกม vs ROX Sniper Lab (Phase A, 20 ต.ค. 2569)

ตรวจจากหน้าจอเกม (ภาษาอังกฤษ, พรีเซต Large) แบบดูอย่างเดียว เทียบกับ data/*.json และสูตรใน dist build (ranker.worker) ของ Lab

## 1. สิ่งที่ตรงกัน (ไม่ต้องแก้)
| หมวด | ผล |
|---|---|
| เลเวลสกิลทุกแท็บ (Novice→Wind Hawk) | ตรงทั้งหมด: Lv10 ทุกตัว ยกเว้น Double Strafe 5, Vulture's Eye 5, Focused Shot 5, Warg Strike 5 |
| คำอธิบายสกิล (Nature Friendly, Wolf Fang, Hawk Mastery) | ตรงกับ skills.json คำต่อคำ |
| เงา Divine Celestial Bow Lv.11 | 6 โหนดตรง: DS II Lv7 (38%), FS II Lv5 (30%), Wild Awakening II Lv4 (+104% Falconry), Prowling Wolf (+1.75%), Ace Tamer Lv3+1 (+2.6%, +3 stack), Nature Friendly I Lv3 (−0.3s, +6%) |
| เงา stat 2 ชุด | ตรง (DEX/LUK +150, Crit +1500, P.DMG +5100, ASPD III +180%, CritDMG +160%, Large +62% / Med +74% / Small +68%, P.ATK +1740, Final Crit +75%, Final P.DMG +90%, Holy/Neutral +72%) และรวมอยู่ในค่าพาเนลแล้ว |
| Pet Thanatos SP Lv60 | สกิลเป็นดาเมจของ pet เอง (Soul Strike 990%, Fiendblade 1760% Ghost) + บัฟ Ghost Enh. ให้เจ้าของ (ไม่มีผลกับดาเมจ Neutral ของเรา) |
| สูตรนกพื้นฐาน | Lab ใช้รูป DEX>INT: 80 + 2·DEX + (DEX/8)^1.8 + INT·2 × 2/12/24/8 ตรงคำอธิบาย Hawk Mastery |
| Hawk Mastery +30% | Lab ไม่ใส่ให้นกที่มาจาก Nature Friendly (ถูก เพราะไม่ใช่การกดใช้เอง) |
| นก/หมาป่า/Owl ติด Crit | Lab ให้ติดเมื่อ Final Crit > Final P.PEN ตรงคำอธิบาย |

## 2. จุดที่ Lab ต่างจากเกม (ต้องแก้หรือต้องเทส)
| # | เรื่อง | ในเกมบอก | Lab ทำ | ผลกระทบ | สถานะ |
|---|---|---|---|---|---|
| 1 | Wild Awakening II (เงา) | Falconry ดาเมจ +104% | ไม่ได้ใส่ (อ่านโหนดอื่นแทน) | Falconry ต่ำไป ×2.04 (~+4% ของรวม) | ผิดชัด แก้ได้เลยเมื่อได้รับอนุญาต |
| 2 | Nature Friendly คูลดาวน์ | "triggers once every 3 seconds" (−0.3s จากเงา = 2.7s) | ให้ Blitz/Assault/Boomerang มีคูลแยกกันตัวละ 2.7s → 49 ครั้ง/นาที | ถ้าคูลรวม จะได้ไม่เกิน ~22 ครั้ง/นาที → ดาเมจนกอาจเกินจริง 2–2.5 เท่า (~29% ของรวม) | ต้องเทส: นับจำนวนครั้งนกใน 60 วิ |
| 3 | Vulture's Eye Lv5 | Final DMG Bonus +30% เมื่อศัตรู ≤1 ตัวในระยะ 4m | ไม่ได้ใส่ ใช้แค่ 42% จากพาเนล | ถ้าพาเนลในเมืองไม่รวม ทุก hit ต่ำไป ×1.21 | ต้องเทส: ดูพาเนลตอนยืนใกล้บอส หรือเทียบ per-hit |
| 4 | Precision Shot | ทริกเกอร์ Nature Friendly ได้ | ไม่ให้ทริกเกอร์อะไรเลย | ตอนเปิด Precision นกหาย | แก้เมื่อเทสยืนยัน |
| 5 | ความเร็วตี | มาจาก ASPD/Final ASPD (+Tiger −100%, Precision −200%) | ตั้งตายตัว 5 ครั้ง/วิ | กระทบทุกอย่างที่ผูกกับการตีปกติ | ต้องเทส: นับ normal attack ต่อวิ |
| 6 | ตัวคูณ Crit | — | ดาเมจ crit = ดิบ × CritDMG/100 (×12.41) | ถ้าเกมใช้ 1+CritDMG จะต่าง 8% | ต้องเทส per-hit crit vs non-crit |
| 7 | FS II ให้ Focused mark | ข้อความ FS II พูดแค่ลดฮีล แต่ Focused Shot เองติด mark | Lab ให้ mark เฉลี่ย 4.83 stack กับลูกธนูทุกลูก | ลูกธนูอาจสูงไปถึง ~39% | ต้องเทส per-hit ธนูก่อน/หลัง FS II |
| 8 | Ace Tamer +2.6% จากเงา | "Beast Attack +2.6%" | บวกต่อ stack (7.6%/stack, 6 stack) | ไม่ชัดว่าต่อ stack หรือก้อนเดียว | ต้องเทส |
| 9 | Prowling Wolf | +50% เมื่อบอสเลือด <20% | ไม่ได้ใส่ | เล็ก (ช่วงท้าย) | ใส่ทีหลังได้ |
| 10 | ค่าที่ฝังตายตัว | Falconry 30%, Prowl 20.75%, Nature 36%, 2.7s | ฮาร์ดโค้ดใน engine.ts ไม่ได้คำนวณจากเลเวล | ถ้าเปลี่ยนสกิล/เงา Lab ไม่ตาม | แก้ให้คำนวณจากเลเวล |
| 11 | Warg Rider +50% P.ATK | ได้ตอนหมาป่าเดินตาม | ใช้ P.ATK พาเนลตรงๆ | ถูกถ้าแคปพาเนลตอนโหมดเดินตาม | เช็คตอนเทส |

## 3. ค่าที่ Lab ทำนาย (Large, Phreeoni, Ace 0 stack) — ใช้เทียบ per-hit ในสนามฝึก
| แหล่ง | non-crit | crit |
|---|---|---|
| Normal attack | 271.9M | 3.347B |
| Owl's Eye | 810.8M | 10.04B |
| Falconry | 313.8M | 3.865B (ถ้าใส่ WA II ≈ 7.89B) |
| Blitz Beat | 1.870B | 23.18B |
| Falcon Assault | 3.737B | 46.36B |
| Hawk Boomerang (ต่อ hit) | 1.247B | 15.45B |
| Prowling Wolf / Warg Bite | 2.146B | 26.60B |
| Shadow DS II | 528.3M | 6.530B |
| Shadow FS II | 1.080B | 13.38B |
รวม 60 วิ (ค่า default): 11.38T

## 4. เทสที่ต้องทำต่อ (เรียงตามผลกระทบ)
1. นับจำนวน Blitz/Assault/Boomerang ใน 60 วิ → ตัดสินข้อ 2
2. per-hit ทุกแหล่งจาก recentlyDamage เทียบตารางข้อ 3 → ตัดสินข้อ 3, 6, 7, 8
3. นับ normal attack ต่อวิ → ข้อ 5
4. เปิด Precision Shot แล้วดูว่านกยังออกไหม → ข้อ 4
