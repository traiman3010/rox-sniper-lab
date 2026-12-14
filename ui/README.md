# Wind Hawk equipment UI preview

ตัวอย่างหน้าจอแยกตามภาพอ้างอิง ใช้ React/Vite และ runtime ที่มีอยู่ ไม่มีการแก้เว็บหลัก

อัปเดตล่าสุด 22 ต.ค.: เลือก Large/Med/Small จากฐานจริงแยกกัน + PvP ชุดร่าง, เป้าหมาย MVP/MINI, เลือกบัฟครบห้าตัว, หน้าตั้งค่า Spooky Lamp ★1–★5 (ปัจจุบัน ★4) พร้อมตารางเทียบที่รอตัวเลขเอฟเฟกต์ และปุ่มซิงก์จากเกมแบบอ่าน/ตรวจ/ใช้ฐานเฉพาะเว็บนี้ ดูรายละเอียดและข้อจำกัดใน `INTEGRATION.md` ส่วนบน

22 ต.ค. ปรับ UX ใหม่เป็นชุดอุปกรณ์ + ผลเปรียบเทียบที่อยู่ด้วยกัน กดอุปกรณ์เพื่อเปิดแผงเฉพาะชิ้น แยกรีไฟน์/Enchant/การ์ด และเห็นส่วนต่างทันที รายละเอียดสูตรและแบบจำลอง 60 วินาทีกดขยายได้ บนมือถือมีแถบผลธรรมดา/นกติดด้านล่าง ใช้โทนขาว ฟ้า และน้ำเงินลดกรอบประดับ

22 ต.ค. (รอบ 2): เพิ่ม **หาตัวเลือก Enchant ที่ดีที่สุด** ในแท็บ Enchant (`src/enchant-ranking.ts`, `src/EnchantRanking.tsx`) ลองทุกสเตทที่ใส่ได้ของช่องที่เลือกหรือทุกช่อง แบบชิ้นนี้หรือทั้งชุด ใช้เป้าหมาย/บัฟ/ความเร็วยิง/พรีเซตเดียวกับชุดทดลอง แสดง DPM % แยกธรรมดา/นก/อื่น ป้ายชนเพดาน และกดใช้ได้ทันที (approx) และ **Divinity 8 ชิ้น** (`src/divinity.ts`, `src/DivinityEditor.tsx`) สลับชิ้นจากคลัง ปรับคุณภาพ/เลเวล/สเตทรอง ส่วนต่างสเตทคงที่ผ่าน `equipment-stats.ts`; ป้าย เซตป้าย และ Flash ยังไม่คิด ข้อมูล `../data/divinity-ui.json` สร้างด้วย `node prepare-divinity.mjs` (ไม่มี UID) ทดสอบใน `qa/ranking.test.ts`, `qa/divinity.test.ts`

6 พ.ย.: กติกาเมือง Enchant ของอันดับ Enchant และ "แนะนำ" (`ENCHANT_CITY_ORDER`, `allowedCities()` ใน `src/enchant-ranking.ts`): แถวที่อยู่เมืองหลัง Geffen แนะนำเฉพาะเมืองเดิม แถวอื่นและแถวว่างเลือกได้ Prontera ถึง Geffen

8 พ.ย.: ลำดับเมือง Enchant ใหม่ตามเจ้าของ (`ENCHANT_CITY_TIERS`): Prontera → Morroc/Einbroch → Izlude/Alberta → Payon → Geffen → Glast Heim → Comodo → Umbala → Juno → Rachel → Veins (เมืองที่คั่นด้วย / อยู่ขั้นเดียวกัน). ช่องเลือกเมืองเรียงตามนี้ และ "ไม่เกิน Geffen" ตอนนี้รวม Morroc, Einbroch และ Payon ด้วย

5 พ.ย.: เพิ่มปุ่ม **แนะนำ** ข้าง "บัฟและสกิล" (`src/suggest-ranking.ts`, `src/Suggestions.tsx`, `qa/suggestions.test.ts`) รวม Enchant/การ์ด/Divinity/รีไฟน์ +1 เป็นรายการเดียวเรียงตาม % DPM เทียบชุดทดลอง กดหยุดได้ ผลขึ้นกับเป้าที่เลือก (ค่า RED ของ Lv.170 ยังไม่มีในข้อมูล)

- หน้าตาใหม่: `src/workbench.css`; UI flow ใน `src/main.tsx`
- ภาพ: `qa/redesign-desktop.png`, `qa/redesign-editor.png`, `qa/redesign-mobile.png`
- การตรวจ UX: `qa/redesign-review.json`; test harness อยู่ใน `qa/responsive-harness.html` ไม่ใช่หน้าของ product
- การปรับรอบนี้ไม่เปลี่ยน engine, สูตรดาเมจ, แค็ตตาล็อก หรือ storage key

เปิด `start-preview.cmd` แล้วเข้า `http://127.0.0.1:5180/`

- เลือกเฉพาะอุปกรณ์ที่แค็ตตาล็อกระบุให้ Wind Hawk ใส่ได้
- จัดตระกูลไอเท็มและเลือกขั้น I–VII ฯลฯ พร้อมรูป sprite จริง
- ปรับรีไฟน์/อัปเกรด/รูการ์ด/Enchant และเลือกการ์ดตามช่องได้
- เริ่มจาก snapshot MVP. Large; เก็บชุดทดลองใน localStorage key แยก `windhawk-equipment-preview.v1`
- บันทึก/โหลด/ลบชุด และ export JSON ได้
- ดาเมจทุกตัวมาจาก `../app/src/core/engine-api.ts` ของ Claude
- 22 ต.ค.: ตามคำขอผู้ใช้ เพิ่ม `src/equipment-stats.ts` ไฟล์เดียวสำหรับประมาณส่วนต่างสเตทคงที่ อุปกรณ์/รีไฟน์/อัปเกรด/การ์ด/Enchant เทียบกับพาเนล Large ที่บันทึกไว้
- `src/engine-bridge.ts` แปลง schema และป้องกัน Warg/การ์ดบวกซ้ำ; รายละเอียดและข้อจำกัดอยู่ใน `INTEGRATION.md`
- schema ที่ขอเพิ่มระบุไว้ใน `../ENGINE-REQUESTS.md`
- รูปและข้อมูลไอเท็มอ้างอิง ROX Stat Lab ของ GDO. จาก Artifact ที่ผู้ใช้ให้มา เก็บสำเนาเพื่อทดสอบในเครื่อง ไม่เผยแพร่ภายนอก

`prepare-preview.mjs` ทำเฉพาะ snapshot/รูปแบบข้อมูลสำหรับหน้าตัวอย่าง ไม่รวมสูตรคำนวณสเตทหรือดาเมจ

## สถานะการตรวจ

- TypeScript และ production build ผ่าน
- ผล QA 15 กรณีใน `qa/results.json` เป็นงาน UI ก่อนเชื่อม API วันที่ 20 ต.ค. ไม่ใช่ผลรับรองสูตรชุดใหม่
- ชุดทดสอบเชื่อม API/พรีเซตปัจจุบัน: `qa/integration.test.ts` + `qa/presets.test.ts` รวม 16 กรณี
- ภาพตัวอย่าง: `qa/desktop-initial.png`, `qa/item-picker.png`, `qa/mobile.png`, `qa/mobile-picker.png`
- ตรวจ hash ไฟล์แอป/ฐานข้อมูลหลัก 10 ไฟล์จากงานวิจัยเดิมแล้วตรงกัน
- API มีแล้วและเชื่อมแล้ว; ใช้ schema ของ API ผ่าน adapter ไม่ส่ง fixture Catalog เข้า engine ตรง ๆ
- Large ยังเป็น approx; ค่าฐานเดิมตรงกันเพราะ anchor identity ไม่ใช่หลักฐานว่าแปลงของใหม่ได้ครบทุกเอฟเฟกต์
