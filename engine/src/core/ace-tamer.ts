/** Explicit interpretations of client Ace text; none is a recovered server rule. */
export interface AceTamerScenario {
  bonusPercentPerStack: number;
  maxStacks: number;
  durationSeconds: number;
  expiry: "refresh-all" | "individual";
  gainTiming: "before-hit" | "after-hit";
  consumedHitBonus: "snapshot" | "live";
  consumedHitGain: "per-hit" | "once" | "none";
}

export class AceTamerClock {
  private expiries: number[] = [];
  peakStacks = 0;
  gained = 0;
  consumed = 0;
  constructor(readonly scenario: AceTamerScenario) {
    if (
      !Number.isFinite(scenario.bonusPercentPerStack) ||
      scenario.bonusPercentPerStack < 0 ||
      scenario.bonusPercentPerStack > 1000 ||
      !Number.isInteger(scenario.maxStacks) ||
      scenario.maxStacks < 1 ||
      scenario.maxStacks > 32 ||
      !Number.isFinite(scenario.durationSeconds) ||
      scenario.durationSeconds <= 0 ||
      scenario.durationSeconds > 3600 ||
      !["refresh-all", "individual"].includes(scenario.expiry) ||
      !["before-hit", "after-hit"].includes(scenario.gainTiming) ||
      !["snapshot", "live"].includes(scenario.consumedHitBonus) ||
      !["per-hit", "once", "none"].includes(scenario.consumedHitGain)
    )
      throw Error("Invalid explicit Ace Tamer scenario");
  }
  stacks(time: number) {
    this.expiries = this.expiries.filter((expiry) => expiry > time + 1e-9);
    return this.expiries.length;
  }
  multiplier(time: number) {
    return 1 + (this.stacks(time) * this.scenario.bonusPercentPerStack) / 100;
  }
  gain(time: number) {
    this.stacks(time);
    if (this.scenario.expiry === "refresh-all") {
      this.expiries = Array(
        Math.min(this.scenario.maxStacks, this.expiries.length + 1),
      ).fill(time + this.scenario.durationSeconds);
    } else {
      if (this.expiries.length >= this.scenario.maxStacks)
        this.expiries.shift();
      this.expiries.push(time + this.scenario.durationSeconds);
    }
    this.gained++;
    this.peakStacks = Math.max(this.peakStacks, this.expiries.length);
  }
  consume(time: number) {
    const stacks = this.stacks(time),
      multiplier = this.multiplier(time);
    this.expiries = [];
    this.consumed += stacks;
    return { stacks, multiplier };
  }
}
