# สแตทพรีเซตเปล่า (อ่านจากหน้าจอเกม)

## อ่านครั้งที่ 1 — 20 ต.ค. 2569 10:34 (ถือธนูเปล่า, ยังมีเงา Shadow ติดอยู่ — ดูหมายเหตุ)
Base: STR 315, AGI 321, VIT 284, INT 296, DEX 514, LUK 443
Max HP 692820, Max SP 29468, P.ATK 7200, M.ATK 2034, DEF 1795, M.DEF 1715
P.PEN 99, M.PEN 147, ASPD 1691, Haste 1384, Hit 2554, Flee 1250, Crit 4378, Anti-Crit 1266
Final ASPD 105.00%, Final Crit 75.00%, Final Damage Bonus 12.00%, Final DMG Reduction 12.00%
Crit DMG Bonus 360.00%, Crit DMG Reduction 11.98%, Physical Lifesteal 57.60%
CD Reduction -100.00%, Cast Time -100.00%, Movement Speed 5.00
P.DMG Bonus 5416, M.DMG Bonus 244, Final P.DMG Bonus 114.00%
P.DMG Reduction 216, M.DMG Reduction 168
Race bonus: Angel 9, Demon 20, Formless 9, Insect 31, Fish 29, Demi-Human 20.5, Undead 14, Dragon 16.5, Plant 16.5, Brute 25.5 (%)
Element bonus (vs monster attribute): Neutral 14, Fire 34, Water 24.5, Wind 11, Earth 39, Poison 9, Holy 14, Shadow 31.5, Ghost 9, Undead 36.5 (%)
Neutral Enhance 144.60%, Holy Enhancement 72.00%, Shadow Enhance 72.60%
Size: Bonus DMG to Large 133.80%, Medium 136.50%, Small 137.80%

หมายเหตุ: Final Crit 75%, Holy Enh 72% ตรงกับค่าของเงา Divine Celestial Bow (Final Crit +75%, Holy/Neutral +72%, Final P.DMG +90%, Large +62%) → เงายังใส่อยู่ ถอดไม่ได้ (ผู้ใช้ยืนยัน) ใช้ค่าพาเนลรวมเงาไปเลย
เป้า Wooden Dummy (L): Neutral, Undead, Large → โบนัสที่ใช้: Undead 14%, Neutral attr 14%, Large 133.8%

## ผลรอบ B0 r1 — 20 ต.ค. 2569 (ไม่มีสกิล, Wooden Dummy (L), 75 วิ, ไฟล์ runs\B0-bare-normal_r1_Bare_20261020T034639Z.json)
- 252 ฮิต ทุกฮิต = 498,507 เท่ากันหมด (ไม่มีสุ่ม, คริทุกนัด), รวม 125,623,764, coverage 100%, ไม่มีแถวรวม
- 3.36 นัด/วิ (ASPD 1691, Final ASPD 105%)
- สูตร Lab (referencePacketHit) ให้ 498,507.85 → floor = 498,507 **ตรงทุกหลัก**:
  floor(P.ATK 7200 × CritDMG 3.6 + P.DMG 5416) = 31,336
  × (1 + Final P.DMG 1.14 − 0) × (1 + Neutral Enh 1.446) × (1 + vs Neutral attr 0.14) × (1 + Undead 0.14) × (1 + Final DMG 0.12) × (0.75 + Large 1.338)
- ยืนยัน: ขนาดใช้ 0.75 + Size% (ไม่ใช่ Size% ตรงๆ แบบไฟล์ Mr.L ซึ่งจะได้ 319K), flat บวกหลังคูณคริ, โบนัสธาตุเป้า/เผ่า/Final DMG เป็นตัวคูณแยก

## ผลรอบ D1 r2 — Phreeoni Lv.160 (สภาพเดียวกับ B0, บอสไม่ตีกลับ, ไฟล์ runs\D1-bare-phreeoni_r2_Bare_20261020T035342Z.json)
- 252 ฮิต ทุกฮิต = 72,626, 3.34 นัด/วิ, coverage 100% (r1 ที่ตายก่อนก็ได้ 72,626 ×6)
- ตัวคูณ Final P.DMG vs ลดดาเมจบอส: เมื่อ Final P.DMG (114%) < Final P.DMG Reduction ของบอส (367.1%) เกมใช้ **1 / (1 + 3.671 − 1.14) = 0.28321** ไม่ใช่ 1 + 1.14 − 3.671 (ติดลบ → Lab ได้ 0) และไม่ใช่พื้น 0.2 แบบไฟล์ Mr.L
- ใส่ตัวนี้ + เผ่า Brute 25.5% แทน Undead 14% → สูตรให้ 72,627.2 (เกม 72,626 ต่าง 1 จากการปัดเศษระหว่างทาง)
- สมมติฐาน: ถ้า bonus ≥ red ใช้ 1 + bonus − red (B0 ยืนยันฝั่งนี้), ถ้า bonus < red ใช้ 1/(1 + red − bonus)
- DEF ของบอสไม่มีผลกับตีคริ (ไม่ต้องใช้ตัวคูณ DEF เพื่อให้ตรง)

## รายการแก้ Lab ที่รอทำ (ผู้ใช้อนุมัติ 20 ต.ค.: แก้ได้)
1. referencePacketHit: ตัวคูณ Final P.DMG vs ลดดาเมจบอส → net = bonus − red; net ≥ 0 ใช้ 1 + net, net < 0 ใช้ 1/(1 − net) (จาก D1)
2. นัดต่อวินาทีตีธรรมดา: ตอนนี้ตายตัว 5 → ตัวเปล่า ASPD 1691 / Final ASPD 105% = 3.36 นัด/วิ (ต้องได้จุดข้อมูลเพิ่มก่อนทำสูตร)
3. Owl's Eye coefficient: 100% + 20%/เลเวล (ตาราง skill-mechanics.json ผิดที่ Lv<10)
4. referenceBirdRaw: โยน error เมื่อ Steel Crow Lv0 → ต้องรองรับ, และสูตรนก/Steel Crow ยังไม่ตรง (ดู B3b)
ลำดับเทส: B1 Owl's Eye Lv5 → B1b Owl's Eye Lv10 → B2 Vulture's Eye Lv5 (Vulture's Eye ต้องมี Owl's Eye Lv5 ก่อน) → B3 Falconry → B3b Steel Crow Lv1 → B3c Steel Crow Lv10

## ผลรอบ B1 r1 — Owl's Eye Lv5 (Wooden Dummy (L), ไฟล์ runs\B1-bare-owl5_r1_Bare_20261020T042604Z.json)
- ตีธรรมดา 258 ฮิต = 498,507 เท่าเดิม (สแตทไม่เปลี่ยน), 3.42 นัด/วิ
- Owl's Eye (1500123) 9 ฮิต = 910,855 ทุกฮิต, ออกทุก ~8.0 วิ พอดี → ตรงกับ Lab ที่ให้ 8 วิ/ครั้ง
- Owl ติดคริ (ใช้ตัวคูณเดียวกับตีธรรมดา)
- Lab ใช้ coefficient Lv5 = 150% (skill-mechanics.json) → ได้ 704,681 ❌
- ถ้า coefficient = 200% → 910,855 ✅ ตรงทุกหลัก

## ผลรอบ B1b — Owl's Eye Lv10 (Wooden Dummy (L))
- Owl's Eye 1,323,202 ×10 ตรงกับที่ทำนาย (coefficient 300%) ✅
- ยืนยัน: Owl's Eye coefficient = 100% + 20%/เลเวล; ตาราง Lab ถูกที่ Lv10, ผิดที่ Lv<10

## ผลรอบ B2 — + Vulture's Eye Lv5 (Wooden Dummy (L))
- สแตท: Final Damage Bonus 12% → 42% (+30%) ค่าอื่นเท่าเดิม → +30% อยู่ในพาเนลแล้ว (PVE ได้เต็ม)
- ตีธรรมดา 632,035 ×258, Owl 1,677,631 ×9; ทำนาย 632,036 / 1,677,632 → ต่าง 1 จากการปัดเศษ ✅ อัตราส่วน 1.26786 = 1.42/1.12 พอดี (Final DMG เป็นตัวคูณแยก ใช้กับทุกแหล่ง)
- หมายเหตุ: ต่าง 1 หน่วยเกิดใน D1 ด้วย → เกมน่าจะปัดเศษกลางทาง ไว้ไล่ทีหลัง ไม่กระทบความแม่นระดับ %

## ผลรอบ B3 — + Falconry Mastery Lv10 (ไม่มี Steel Crow/Hawk Mastery)
- นกไม่ออกเลย เพราะนกตัวที่ใช้อยู่ต้องมี Nature Friendly (ผู้ใช้เปลี่ยนนกในรอบถัดไป)
- แก้ข้อมูลตัวอ่าน: seq/skillId เป็น string → รายงาน seq0 เดิมผิด; แถว Owl เป็น seq 0 ทุกแถว (ค่าต่อฮิตยังตรง), ตีธรรมดาไม่เคยเป็น seq 0

## ผลรอบ B3b — + Steel Crow Lv1, เปลี่ยนนกใหม่ (P.ATK 7200→8384) (runs\B3b-bare-falconry10-crow1_r1_Bare_20261020T045615Z.json)
- ตีธรรมดา 718,006 ×252 (ทำนาย 717,999, ต่าง ≈ 0.001% — P.ATK จริงน่าจะมีทศนิยม)
- Owl's Eye 1,935,544 ×9 (ทำนาย 1,935,541) + ฮิตแรกที่ t=0 เป็น 14,340,666 (=7.41 เท่า) ยังอธิบายไม่ได้ เกมนับเป็น Owl's Eye เอง ต้องเทสซ้ำ
- นก (ไม่มีรหัส, เกมนับเป็น Other Damage): 25 ฮิต × 233,393 เท่ากันหมด ไม่คริ, ~0.33 ครั้ง/วิ แบบสุ่ม
- ทำนายนกไว้ 196,371–221,848 → ไม่ตรง (สูงกว่า ~5%). ถ้าใช้ขนาดเต็ม ต้องมี raw 4,918 (ฐานไม่มี Steel Crow 4,185.8) → ส่วน Steel Crow โดยนัย = 366 แต่ Lv1 ควรได้ 110.8 (DEX) / 67.2 (INT) → ต้องได้จุดข้อมูลที่ 2 (B3c)
- แถว seq 0 รวมแพ็กเก็ตถัดไปเข้าแถวเดียว → skillId ต่อแถวเชื่อไม่ได้สำหรับ seq 0 ใช้ค่าดาเมจ + ยอดสะสมแทน
