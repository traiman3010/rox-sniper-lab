import type { FlashSettings } from "./types";

// Baseline 4.2.5.260928.2: rune light 1 / skill 21067, Spear of Eternity.
// Tooltip coefficients are verified; the damage bucket and server trigger rules are not.
export const FLASH = { bonus: 84, duration: 6, cooldown: 12 } as const;

export function flashModel(settings: FlashSettings, attackEvents: number) {
  const eventRate = Math.max(0, attackEvents) + settings.extraEventsPerSecond;
  const successRate = (eventRate * settings.chance) / 100;
  // Renewal approximation: independent Poisson events after the cooldown.
  // cooldownStarts is explicit because the client does not prove when server ICD begins.
  const locked =
    settings.cooldownStarts === "trigger"
      ? FLASH.cooldown
      : FLASH.cooldown + FLASH.duration;
  const estimate =
    successRate > 0 ? FLASH.duration / (locked + 1 / successRate) : 0;
  const uptime =
    settings.uptimeMode === "estimate"
      ? estimate
      : Math.min(100, Math.max(0, settings.uptime)) / 100;
  return {
    enabled: settings.enabled,
    uptime: settings.enabled ? (settings.mode === "active" ? 1 : uptime) : 0,
    multiplier: settings.enabled
      ? 1 + (FLASH.bonus / 100) * (settings.mode === "active" ? 1 : uptime)
      : 1,
    eventRate,
  };
}
