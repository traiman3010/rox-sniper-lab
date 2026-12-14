"""Continuous READ-ONLY sampler for the ROX Training Ground (TRAINING-TEST-PLAN.md section 4).

Polls TrainingModel (trainingRecordDic / recentlyDamage / pet + summon links) every
--interval seconds through the existing SHA-bound reader in claude/app/scripts.
Only OpenProcess(READ|QUERY) + ReadProcessMemory are used: no game memory writes,
no game function calls (no StartRecord/StopRecord/ResetRecord), no input, no
credentials. Writes exactly one JSON file per run under claude/training/runs/.

Usage:
  python sample_training.py --test-id T1-normal-nobuff --repeat 1 --preset Large --target "Phreeoni Lv.160"
  python sample_training.py --preview                 # one read, print, write nothing
  python sample_training.py --summarize runs/<file>.json
"""
from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import statistics
import struct
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCRIPTS = HERE.parent / "app" / "scripts"
sys.path.insert(0, str(SCRIPTS))

from character_reader_layouts import select_layout, validate_source_code, validate_loaded_code  # noqa: E402
from export_owned_divinity import number  # noqa: E402
from export_owned_equipment import EquipmentReader  # noqa: E402
from identify_owned_character import identify  # noqa: E402
from probe_owned_divinity_runtime import GAME, Lua53Tables, ReadOnlyProcess, probe  # noqa: E402
from sync_owned_character import CONFIG, choose_character, discover_targets  # noqa: E402

TRAINING_LUA = HERE.parents[1] / "research/client-lua/assets/resources/lua/lua/model_trainingmodel.bytes"
TRAINING_SHA = "081f0ca1444d63731e73b55297a32bc92bda6083e6f1d34157c72f45e732846d"
TOTAL_FIELDS = ("totalDamage", "normalDamage", "otherDamage")
FLAGS = ("isRecordIng", "isAIOpen", "isPetAIOpen", "isInvincible", "isRestore")
PRESET_SIZE = {"Small": "Small", "Med": "Medium", "Large": "Large"}
RUNS = HERE / "runs"
SCHEMA = "rox-training-run/1"


# ---------------------------------------------------------------- reader ---

def damage_str(value):
    """Exact int64 as decimal string; a Lua double keeps repr with a 'd:' prefix."""
    raw, tag = value
    if tag == 19:
        return str(number(value, 0, 2**63 - 1))
    if tag == 3:
        return "d:" + repr(struct.unpack("<d", struct.pack("<Q", raw))[0])
    raise ValueError("Unexpected damage numeric type")


def to_int(s):
    if s is None:
        return 0
    if s.startswith("d:"):
        return int(float(s[2:]))
    return int(s)


class TrainingReader(EquipmentReader):
    """Copy of scripts/capture_training_observation.TrainingReader (bounded, read-only)
    with recent rows also carrying their Lua table address (row identity for dedupe)."""

    def numeric_nodes(self, value, maximum=256):
        address = self.lua.table_value(value)
        h = self.lua.table_header(address)
        if h["arraySize"] > maximum or h["nodeCount"] > max(256, maximum * 2):
            raise ValueError("Training table allocation exceeds bound")
        if h["arraySize"]:
            data = self.memory.read(h["array"], h["arraySize"] * 16)
            for i in range(h["arraySize"]):
                item = self.lua.tvalue(data, i * 16)
                if item[1] != 0:
                    yield (i + 1, 19), item
        data = self.memory.read(h["node"], h["nodeCount"] * 32)
        for offset in range(0, len(data), 32):
            item = self.lua.tvalue(data, offset)
            if item[1] != 0:
                yield self.lua.tvalue(data, offset + 16), item

    def by_uid(self, value, uid):
        matches = []
        for key, item in self.numeric_nodes(value, 512):
            raw, tag = key
            if tag == 19:
                same = raw == int(uid)
            elif tag in (68, 84):
                same = self.lua.matching_string(raw, uid)
            elif tag == 3:
                n = struct.unpack("<d", struct.pack("<Q", raw))[0]
                if abs(n) > 2**53 - 1:
                    raise ValueError("Lossy numeric UID in training map")
                same = str(number(key, 1, 2**53 - 1)) == uid
            else:
                raise ValueError("Unknown training UID key representation")
            if same:
                matches.append(item)
        if len(matches) > 1:
            raise ValueError("Duplicate own UID key in training map")
        return matches[0] if matches else None

    def optional(self, table, field):
        value = self.lua.lookup(table, field)
        return None if value is None or value[1] == 0 else value

    def damage_map(self, value):
        if value is None:
            return {}
        out = {}
        for key, item in self.numeric_nodes(value):
            k = str(number(key, 0, 2**31 - 1))
            if k in out:
                raise ValueError("Duplicate skill/buff damage key")
            out[k] = damage_str(item)
        return out

    def aggregate(self, value):
        if value is None:
            return None
        table = self.lua.table_value(value)
        out = {}
        for field, name in zip(TOTAL_FIELDS, ("total", "normal", "other")):
            item = self.optional(table, field)
            out[name] = damage_str(item) if item else None
        out["skill"] = self.damage_map(self.optional(table, "skillDamage"))
        out["buff"] = self.damage_map(self.optional(table, "buffDamage"))
        return out

    def recent(self, value):
        if value is None:
            return None
        rows = []
        for item in self.indexed_values(value, 10):
            address = self.lua.table_value(item)
            row = {"addr": hex(address)}
            for field in ("totalDamage", "val"):
                v = self.optional(address, field)
                row[field] = damage_str(v) if v else None
            for field in ("seq", "skillId", "buffId"):
                v = self.optional(address, field)
                row[field] = self.scalar(v, {"type": 6}) if v else None
            for field in ("isPet", "isMonster"):
                v = self.optional(address, field)
                row[field] = self.boolean(v) if v else None
            rows.append(row)
        return rows

    def training(self, models, uid):
        value = self.lua.lookup(models, "TrainingModel")
        if value is None or value[1] == 0:
            return {"status": "model-not-loaded", "flags": None, "self": None, "pet": None,
                    "petUid": None, "summon": None, "summonUid": None, "recent": None}
        model = self.lua.table_value(value)
        flags = {}
        for name in FLAGS:
            v = self.optional(model, name)
            flags[name] = self.boolean(v) if v else None
        records = self.optional(model, "trainingRecordDic")
        recent = self.optional(model, "recentlyDamage")
        out = {"status": "fields-present" if records is not None else "records-not-initialized", "flags": flags,
               "self": self.aggregate(self.by_uid(records, uid)) if records else None,
               "recent": self.recent(self.by_uid(recent, uid)) if recent else None}
        for category, field in (("pet", "trainingRecordPlayerPetDic"), ("summon", "trainingRecordPlayerMonsterDic")):
            links = self.optional(model, field)
            linked = self.by_uid(links, uid) if links else None
            linked_uid = self.uid(linked) if linked else None
            if linked_uid == uid:
                raise ValueError("Self UID incorrectly reused as owned pet/summon")
            out[category + "Uid"] = linked_uid
            out[category] = self.aggregate(self.by_uid(records, linked_uid)) if records and linked_uid else None
        return out


def identify_any(lua, models, expected_uid):
    """identify() but a preset without a 'name' field (fresh/bare preset) is allowed:
    planName = None, planNameMissing = True. Used only with --allow-any-preset."""
    try:
        return identify(lua, models, expected_uid)
    except ValueError as e:
        if "field missing: name" not in str(e):
            raise
    reader = EquipmentReader(lua)
    user = lua.table_value(reader.field(models, "UserModel"))
    role = lua.table_value(reader.field(user, "roleData"))
    result = {"expectedCharacterMatched": True, "uid": reader.uid(reader.field(user, "uid")),
              "level": number(reader.field(role, "level"), 1, 1000),
              "job": number(reader.field(role, "job"), 0, 2 ** 32 - 1)}
    build = lua.table_value(reader.field(models, "BuildModel"))
    virtual = lua.lookup(build, "m_virtualPlan")
    if virtual is not None and virtual[1] != 0:
        result["planKind"] = "virtual-preview"
    else:
        data = lua.table_value(reader.field(build, "data"))
        stored_index = lua.lookup(data, "index")
        result.update(planKind="current-plan", planIndex=number(stored_index, 0, 99) if stored_index is not None else 0)
    result.update(planName=None, planNameMissing=True)
    return result


class Session:
    """One-time validation (hashes, layout, code prefix); then a fresh bounded
    read-only handle per sample (each sample keeps the reader's 16 MiB budget)."""

    def __init__(self, uid, ident_fn=identify):
        self.uid = uid
        self.ident_fn = ident_fn
        if hashlib.sha256(TRAINING_LUA.read_bytes()).hexdigest() != TRAINING_SHA:
            raise ValueError("Training source schema evidence changed")
        targets = discover_targets()
        self.instances = len(targets)
        target = choose_character(targets, uid, lambda t: probe(t["pid"], int(t["base"], 0),
                                  on_models=lambda lua, models: ident_fn(lua, models, uid)))
        self.pid, self.base = target["pid"], int(target["base"], 0)
        source = GAME.parent / "GameAssembly.dll"
        self.native_sha = hashlib.sha256(source.read_bytes()).hexdigest()
        self.metadata_sha = hashlib.sha256(
            (GAME.parent / "rox_Data/il2cpp_data/Metadata/global-metadata.dat").read_bytes()).hexdigest()
        self.layout = select_layout(self.native_sha, self.metadata_sha)
        from inspect_divinity_native_network import PEFile
        self.code_checks = validate_source_code(PEFile(source), self.layout)
        memory = ReadOnlyProcess(self.pid)
        try:
            validate_loaded_code(memory, self.base, self.code_checks)
        finally:
            memory.close()

    def _models(self, memory):
        layout, base = self.layout, self.base
        parent_class = memory.pointer(base + layout["singletonCacheRva"]) if layout["singletonCacheRva"] is not None else 0
        if parent_class == 0:
            internal_class = memory.pointer(base + layout["internalGlobalsTypeInfoRva"])
            if memory.class_name_at(internal_class) != "InternalGlobals":
                raise ValueError("XLua InternalGlobals TypeInfo mismatch")
            pool = memory.pointer(memory.pointer(internal_class + 0xB8) + 0x18)
            if memory.class_name(pool) != "ObjectTranslatorPool":
                raise ValueError("XLua translator pool instance mismatch")
            translator = memory.pointer(pool + 0x20)
            if memory.class_name(translator) != "ObjectTranslator":
                raise ValueError("XLua translator mismatch")
            lua_env = memory.pointer(translator + 0x38)
        else:
            if memory.class_name_at(parent_class) != "TSingletonComponent`1":
                raise ValueError("Singleton class mismatch")
            manager = memory.pointer(memory.pointer(parent_class + 0xB8))
            if memory.class_name(manager) != "LuaScriptManager":
                raise ValueError("Singleton instance is not LuaScriptManager")
            lua_env = memory.pointer(manager + 0x18)
        if memory.class_name(lua_env) != "LuaEnv":
            raise ValueError("Lua environment mismatch")
        lua = Lua53Tables(memory)
        globals_table = lua.global_table(memory.pointer(lua_env + 0x10))
        app = lua.table_value(lua.lookup(globals_table, "App"))
        data_manager = lua.table_value(lua.lookup(app, "dataManager"))
        models = lua.table_value(lua.closure_upvalue(lua.lookup(data_manager, "GetModel"), 0))
        return lua, models

    def read(self):
        memory = ReadOnlyProcess(self.pid)
        memory.source_sha256 = self.native_sha
        memory.native_layout_id = self.layout["id"]
        try:
            lua, models = self._models(memory)
            ident = self.ident_fn(lua, models, self.uid)
            training = TrainingReader(lua).training(models, self.uid)
            return ident, training
        finally:
            memory.close()


# --------------------------------------------------------------- helpers ---

def utc_now():
    return datetime.datetime.now(datetime.timezone.utc)


def iso(dt):
    return dt.strftime("%Y-%m-%dT%H:%M:%S.") + f"{dt.microsecond // 1000:03d}Z"


def agg_total(a):
    return to_int(a["total"]) if a and a.get("total") is not None else 0


def sum_check(a):
    if not a or a.get("total") is None:
        return None
    parts = to_int(a["normal"]) + to_int(a["other"]) + sum(map(to_int, a["skill"].values())) + sum(map(to_int, a["buff"].values()))
    return parts == to_int(a["total"])


def counters(a):
    """Flatten an aggregate to {name: int} for monotonicity checks."""
    if not a:
        return {}
    out = {k: to_int(a[k]) for k in ("total", "normal", "other") if a.get(k) is not None}
    out.update({"skill:" + k: to_int(v) for k, v in a["skill"].items()})
    out.update({"buff:" + k: to_int(v) for k, v in a["buff"].items()})
    return out


def decreased(prev, cur):
    return [k for k, v in prev.items() if cur.get(k, 0) < v]


def source_key(row):
    actor = "pet" if row.get("isPet") else ("summon" if row.get("isMonster") else "self")
    # ids/seq come back as strings ("0" = none), so compare as text
    sid, bid = str(row.get("skillId") or 0), str(row.get("buffId") or 0)
    sid, bid = ("" if sid == "0" else sid), ("" if bid == "0" else bid)
    if sid:
        return f"{actor}:skill:{sid}"
    if bid:
        return f"{actor}:buff:{bid}"
    return f"{actor}:unnamed"


class RecentTracker:
    """recentlyDamage keeps the newest 10 rows (inserted at index 1). A row is one
    damage packet unless later packets with the same seq merge into it (seq 0 does).
    Identity = (table address, seq). New row -> 'new' event; grown row -> 'merge'."""

    def __init__(self):
        self.seen = {}

    def prime(self, rows):
        for r in rows or []:
            self.seen[(r["addr"], r["seq"])] = to_int(r["totalDamage"])

    def update(self, rows, t, wall):
        events, gap = [], False
        rows = rows or []
        for r in rows:
            key = (r["addr"], r["seq"])
            cur = to_int(r["totalDamage"])
            # A smaller total under a known key = freed row address reused by a new row.
            if key not in self.seen or cur < self.seen[key]:
                events.append({"t": t, "wall": wall, "kind": "new", "src": source_key(r), "seq": r["seq"],
                               "skillId": r["skillId"], "buffId": r["buffId"], "isPet": r["isPet"],
                               "isMonster": r["isMonster"], "value": str(cur), "rowVal": r["val"], "addr": r["addr"]})
            elif cur > self.seen[key]:
                events.append({"t": t, "wall": wall, "kind": "merge", "src": source_key(r), "seq": r["seq"],
                               "skillId": r["skillId"], "buffId": r["buffId"], "isPet": r["isPet"],
                               "isMonster": r["isMonster"], "value": str(cur - self.seen[key]),
                               "rowTotal": str(cur), "addr": r["addr"]})
            self.seen[key] = cur
        # The oldest visible row is also new and the list is full -> older rows may have been missed.
        if len(rows) >= 10 and events and (rows[-1]["addr"], rows[-1]["seq"]) in {(e["addr"], e["seq"]) for e in events if e["kind"] == "new"}:
            gap = True
        events.reverse()  # oldest first
        return events, gap


# ----------------------------------------------------------------- run ---

def check_identity(ident, uid, plan_name):
    problems = []
    if not ident.get("expectedCharacterMatched") or ident.get("uid") != uid:
        problems.append("uid")
    if ident.get("planKind") != "current-plan":
        problems.append(f"planKind={ident.get('planKind')}")
    if plan_name and ident.get("planName") != plan_name:
        problems.append(f"preset '{ident.get('planName')}' != '{plan_name}'")
    return problems


def sample_record(t, wall, read_ms, training, tracker_events, gap):
    return {"t": None if t is None else round(t, 3), "wall": wall, "readMs": read_ms,
            "self": training["self"], "pet": training["pet"], "summon": training["summon"],
            "petUid": training["petUid"], "summonUid": training["summonUid"],
            "flags": training["flags"], "status": training["status"],
            "recent": training["recent"], "newEvents": len(tracker_events), "recentGapSuspected": gap,
            "sumCheck": sum_check(training["self"]), "petSumCheck": sum_check(training["pet"])}


def run(args):
    config = json.loads(CONFIG.read_text("utf-8"))
    uid = config["characterUid"]
    if args.allow_any_preset:
        plan_name = None  # skip only the preset-name check; uid/current-plan checks still apply
    else:
        if args.preset not in PRESET_SIZE:
            print(f"[sampler] preset {args.preset} needs --allow-any-preset", flush=True)
            return 2
        plan_name = next(p["expectedName"] for p in config["presets"] if p["size"] == PRESET_SIZE[args.preset])
    print(f"[sampler] attaching (uid {uid}, expecting preset '{plan_name or 'ANY'}') ...", flush=True)
    session = Session(uid, identify_any if args.allow_any_preset else identify)
    ident, training = session.read()
    problems = check_identity(ident, uid, plan_name)
    if problems:
        print("[sampler] IDENTITY MISMATCH, not starting: " + "; ".join(problems), flush=True)
        return 2
    base_total = agg_total(training["self"])
    if base_total != 0 and not args.allow_nonzero_start:
        print(f"[sampler] STOP: training stats not reset (self total = {base_total}). Reset in game, then rerun.", flush=True)
        return 3

    created = utc_now()
    RUNS.mkdir(parents=True, exist_ok=True)
    path = RUNS / f"{args.test_id}_r{args.repeat}_{args.preset}_{created.strftime('%Y%m%dT%H%M%SZ')}.json"
    tracker = RecentTracker()
    tracker.prime(training["recent"])
    payload = {
        "schema": SCHEMA, "testId": args.test_id, "repeat": args.repeat, "preset": args.preset,
        "target": args.target, "createdUtc": iso(created),
        "character": {"uid": uid, "name": None, "plan": ident.get("planKind"), "planIndex": ident.get("planIndex"),
                      "presetName": ident.get("planName"), "allowAnyPreset": bool(args.allow_any_preset), "presetNameMissing": bool(ident.get("planNameMissing")), "level": ident.get("level"), "job": ident.get("job")},
        "readerVersion": {"nativeSha": session.native_sha, "metadataSha": session.metadata_sha,
                          "layoutId": session.layout["id"], "trainingLuaSha": TRAINING_SHA,
                          "scriptSha256": hashlib.sha256(Path(__file__).read_bytes()).hexdigest()},
        "process": {"pidHistoricalOnly": session.pid, "roxInstances": session.instances},
        "conditions": {"selfBuffsPressed": [], "buffPressTimesT": {}, "autoBattle": None, "autoSkillList": [],
                       "activeSkillsRemoved": [], "stacksAtStart": None, "monsterAI": None, "pet": None,
                       "cardSwap": None, "consumables": [], "partyOrOtherPlayers": None, "userNote": args.note or ""},
        "panelAtStart": None,
        "baseline": {"selfTotal": str(base_total), "petTotal": str(agg_total(training["pet"])),
                     "recentRowsAtStart": len(training["recent"] or [])},
        "samples": [], "events": [],
        "end": None, "final": None, "valid": None, "invalidReason": None,
        "notes": ["recentlyDamage has no crit flag; per-hit values are exact but crit is not labelled by the game table.",
                  "Event t/wall = local poll time when the row was first seen, not server hit time.",
                  "kind=merge: a later packet with the same seq was added into an existing row (seq 0 rows merge many hits).",
                  "recentGapSuspected: >10 rows arrived between polls, some packets may be missing from events."],
    }
    pre = []  # pre-first-hit samples (keep last 3)
    first_perf = None
    last_change_t = 0.0
    last_total = base_total
    last_change_perf = None
    prev_counters = {**{"self:" + k: v for k, v in counters(training["self"]).items()},
                     **{"pet:" + k: v for k, v in counters(training["pet"]).items()}}
    errors = consecutive = drop_streak = 0
    reason = None
    wait_start = time.perf_counter()
    print("[sampler] READY - start attacking (พร้อมแล้ว เริ่มตีได้)", flush=True)
    next_tick = time.perf_counter()
    try:
        while True:
            next_tick += args.interval
            delay = next_tick - time.perf_counter()
            if delay > 0:
                time.sleep(delay)
            else:
                next_tick = time.perf_counter()
            p0 = time.perf_counter()
            wall = iso(utc_now())
            try:
                ident, training = session.read()
            except Exception as e:  # noqa: BLE001 - a failed read is recorded, not fatal
                errors += 1
                consecutive += 1
                rec = {"t": None if first_perf is None else round(p0 - first_perf, 3), "wall": wall, "error": str(e)}
                (payload["samples"] if first_perf is not None else pre).append(rec)
                if consecutive >= 5:
                    reason = "read-errors"
                    break
                continue
            consecutive = 0
            read_ms = round((time.perf_counter() - p0) * 1000, 1)
            if check_identity(ident, uid, plan_name):
                reason = "identity-changed"
                payload["identityAtEnd"] = ident
                break
            cur_counters = {**{"self:" + k: v for k, v in counters(training["self"]).items()},
                            **{"pet:" + k: v for k, v in counters(training["pet"]).items()}}
            dec = decreased(prev_counters, cur_counters)
            if dec:
                # A single bad read (record table briefly missing/replaced) looks like a reset.
                # Only stop if the drop persists for --reset-confirm consecutive samples.
                drop_streak += 1
                payload.setdefault("transientDrops", []).append(
                    {"wall": wall, "keys": dec, "self": training["self"], "streak": drop_streak})
                if drop_streak >= args.reset_confirm:
                    reason = "counter-reset"
                    payload["counterResetKeys"] = dec
                    break
                continue
            drop_streak = 0
            prev_counters = cur_counters
            total = agg_total(training["self"])
            if first_perf is None and total > base_total:
                first_perf = p0
                last_change_perf = p0
                payload["end"] = {"firstHitWall": wall}
                for i, s in enumerate(pre[-3:]):
                    s["t"] = round(s.pop("_perf") - first_perf, 3) if "_perf" in s else None
                    payload["samples"].append(s)
                print(f"[sampler] first hit at {wall}", flush=True)
            t = None if first_perf is None else p0 - first_perf
            events, gap = tracker.update(training["recent"], None if t is None else round(t, 3), wall)
            payload["events"].extend(events)
            rec = sample_record(t, wall, read_ms, training, events, gap)
            if first_perf is None:
                rec["_perf"] = p0
                pre.append(rec)
                pre[:] = pre[-3:]
                if args.wait_seconds and p0 - wait_start > args.wait_seconds:
                    reason = "no-hit-timeout"
                    break
                continue
            payload["samples"].append(rec)
            if total != last_total:
                last_total = total
                last_change_perf = p0
                last_change_t = t
            if p0 - last_change_perf >= args.idle_seconds:
                reason = "idle"
                break
            if t >= args.max_seconds:
                reason = "max-seconds"
                break
    except KeyboardInterrupt:
        reason = "ctrl-c"
    for s in pre:
        s.pop("_perf", None)
    if first_perf is None:
        payload["samples"] = pre[-3:]
    last = next((s for s in reversed(payload["samples"]) if "error" not in s), None)
    end = payload["end"] or {"firstHitWall": None}
    end.update({"reason": reason, "durationSec": round(last_change_t, 3) if first_perf is not None else 0.0,
                "lastChangeT": round(last_change_t, 3), "samplesCount": len(payload["samples"]),
                "errorCount": errors, "eventsCount": len(payload["events"]),
                "gapSamples": sum(1 for s in payload["samples"] if s.get("recentGapSuspected"))})
    payload["end"] = end
    payload["final"] = {"self": last["self"], "pet": last["pet"], "summon": last["summon"]} if last else None
    with path.open("x", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=1)
    print(f"[sampler] saved {path}", flush=True)
    print(json.dumps(summarize(payload), ensure_ascii=False, indent=1), flush=True)
    print("\n==============================================\n  SAVED - you may reset the in-game stats now\n  บันทึกแล้ว ตอนนี้ reset สถิติในเกมได้\n==============================================", flush=True)
    return 0


# ------------------------------------------------------------- summary ---

def summarize(payload):
    final = payload.get("final") or {}
    def cat(a):
        if not a:
            return None
        return {"total": a["total"], "normal": a["normal"], "other": a["other"],
                "skillSum": str(sum(map(to_int, a["skill"].values()))), "buffSum": str(sum(map(to_int, a["buff"].values()))),
                "skill": a["skill"], "buff": a["buff"]}
    per = {}
    for e in payload.get("events", []):
        d = per.setdefault(e["src"], {"new": [], "merge": [], "seq0": 0})
        d[e["kind"]].append(to_int(e["value"]))
        if str(e.get("seq")) == "0" and e["kind"] == "new":
            d["seq0"] += 1
    sources = {}
    for k, d in sorted(per.items()):
        v = sorted(d["new"])
        s = {"rows": len(v), "mergeUpdates": len(d["merge"]), "seq0Rows": d["seq0"],
             "sum": str(sum(v) + sum(d["merge"]))}
        if v:
            s.update(min=str(v[0]), median=str(int(statistics.median(v))), max=str(v[-1]))
            # Heuristic two-cluster split at the largest ratio gap (crit is NOT flagged by the game).
            if len(v) >= 4:
                gaps = [(v[i + 1] / v[i] if v[i] else 0, i) for i in range(len(v) - 1)]
                ratio, i = max(gaps)
                if ratio >= 1.3:
                    lo, hi = v[:i + 1], v[i + 1:]
                    s["clusterSplit"] = {"ratio": round(ratio, 3), "low": {"n": len(lo), "median": str(int(statistics.median(lo)))},
                                         "high": {"n": len(hi), "median": str(int(statistics.median(hi)))}}
        sources[k] = s
    ev_total = sum(to_int(e["value"]) for e in payload.get("events", []))
    seen_total = agg_total(final.get("self")) + agg_total(final.get("pet")) - to_int(payload["baseline"]["selfTotal"]) - to_int(payload["baseline"]["petTotal"])
    return {"file": payload.get("testId") and f"{payload['testId']} r{payload['repeat']} {payload['preset']}",
            "end": payload.get("end"), "self": cat(final.get("self")), "pet": cat(final.get("pet")),
            "summon": cat(final.get("summon")), "sources": sources,
            "eventCoverage": {"eventsSum": str(ev_total), "selfPlusPetDelta": str(seen_total),
                              "pct": round(100 * ev_total / seen_total, 2) if seen_total else None}}


def preview():
    config = json.loads(CONFIG.read_text("utf-8"))
    uid = config["characterUid"]
    session = Session(uid)
    t0 = time.perf_counter()
    ident, training = session.read()
    ms = round((time.perf_counter() - t0) * 1000, 1)
    times = []
    for _ in range(5):
        a = time.perf_counter()
        session.read()
        times.append(round((time.perf_counter() - a) * 1000, 1))
    print(json.dumps({"pid": session.pid, "roxInstances": session.instances, "identity": ident,
                      "readMs": [ms] + times, "training": training,
                      "sumCheck": sum_check(training["self"]), "petSumCheck": sum_check(training["pet"])},
                     ensure_ascii=False, indent=1))
    return 0


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:  # noqa: BLE001
        pass
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--test-id")
    p.add_argument("--repeat", type=int)
    p.add_argument("--preset", choices=sorted(PRESET_SIZE) + ["Bare"])
    p.add_argument("--target")
    p.add_argument("--max-seconds", type=float, default=75)
    p.add_argument("--idle-seconds", type=float, default=5)
    p.add_argument("--interval", type=float, default=0.5)
    p.add_argument("--wait-seconds", type=float, default=600, help="give up if no first hit within this (0 = never)")
    p.add_argument("--note")
    p.add_argument("--reset-confirm", type=int, default=4, help="consecutive decreased samples before treating as a real reset")
    p.add_argument("--allow-nonzero-start", action="store_true", help="do not require reset stats; first hit = total above start")
    p.add_argument("--allow-any-preset", action="store_true", help="skip only the preset-name check (actual preset name is still recorded)")
    p.add_argument("--preview", action="store_true", help="one read, print, write nothing")
    p.add_argument("--summarize", help="print the summary of an existing run file")
    args = p.parse_args()
    if args.summarize:
        print(json.dumps(summarize(json.loads(Path(args.summarize).read_text("utf-8"))), ensure_ascii=False, indent=1))
        return 0
    if args.preview:
        return preview()
    missing = [n for n in ("test_id", "repeat", "preset", "target") if getattr(args, n) in (None, "")]
    if missing:
        p.error("required: " + ", ".join("--" + m.replace("_", "-") for m in missing))
    return run(args)


if __name__ == "__main__":
    raise SystemExit(main())
