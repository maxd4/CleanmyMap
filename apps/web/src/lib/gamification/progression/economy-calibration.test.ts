import { describe, expect, it } from "vitest";
import { ECONOMY_FAMILIES, ECONOMY_IMPACT_THRESHOLDS, ECONOMY_MILESTONE_XP, economyLevel, economyLevelRequired, economyTerrainBaseXp, economyTierXp, economyTiers, simulateEconomyFamily, type EconomyFamily } from "./economy-calibration";

describe("candidate monthly engagement economy", () => {
  it("uses a 1.5, 2, 2.5, then constant 3 XP cost", () => {
    expect([1,2,3,4,5,6,10,500].map(economyLevelRequired)).toEqual([0,1.5,3.5,6,9,12,24,1494]);
    for (let level=2;level<=500;level++) {
      expect(economyLevel(economyLevelRequired(level))).toBe(level);
      expect(economyLevel(economyLevelRequired(level)-0.0001)).toBe(level-1);
    }
    expect(economyLevel(100000)).toBe(500);
  });
  it("has positive credit at each actual tier and each grade belongs to a tier", () => {
    for (const family of Object.keys(ECONOMY_FAMILIES) as EconomyFamily[]) {
      for (let n=0;n<=1000;n++) {
        const t=economyTiers(family,n);
        expect(t.next).toBeGreaterThan(n);
        expect(t.nextGrade).toBeGreaterThan(n);
        expect(t.grade===0||t.reached.includes(t.grade)).toBe(true);
        if(t.current>0) expect(economyTierXp(family,t.current)).toBeGreaterThan(0);
      }
    }
    expect(Object.values(ECONOMY_MILESTONE_XP).every(x=>x>0)).toBe(true);
  });
  it("recognizes a monthly participant from the first month and keeps a stable long-run pace", () => {
    const total=(months:number)=>simulateEconomyFamily("participation",months).xp+simulateEconomyFamily("regularity",months).xp;
    expect([1,3,6,12,24].map(total)).toEqual([1.5,4.5,8.25,14.25,26.25]);
    expect([1,3,6,12,24].map(n=>economyLevel(total(n)))).toEqual([2,3,4,6,10]);
    expect(economyTiers("participation",12)).toMatchObject({grade:12,gradeRank:4,next:15,nextGrade:18});
  });
  it("deduplicates role base credit without excluding coorganizers", () => {
    expect(economyTerrainBaseXp(true,1)).toBe(1);
    expect(economyTerrainBaseXp(true,4)).toBe(0.75);
    expect(economyTerrainBaseXp(false,4)).toBe(0.25);
    expect(economyTerrainBaseXp(false,null)).toBe(0);
    expect(()=>economyTerrainBaseXp(true,0)).toThrow();
  });
  it("rejects malformed or excessive proof counts and non-tiers", () => {
    for(const n of [-1,0.5,NaN,Infinity,100001]) expect(()=>economyTiers("participation",n)).toThrow();
    expect(()=>economyTierXp("participation",0)).toThrow();
    expect(()=>economyTierXp("participation",5)).toThrow();
    expect(()=>economyLevel(-1)).toThrow();
  });
  it("uses finite impact marks close to monthly quantities, not unlimited volume XP", () => {
    expect(ECONOMY_IMPACT_THRESHOLDS.waste[0]).toBe(5);
    expect(ECONOMY_IMPACT_THRESHOLDS.butts[0]).toBe(500);
    expect(ECONOMY_IMPACT_THRESHOLDS.waste.filter(n=>n<=60)).toHaveLength(6);
    expect(ECONOMY_IMPACT_THRESHOLDS.butts.filter(n=>n<=6000)).toHaveLength(6);
    expect(ECONOMY_IMPACT_THRESHOLDS.waste).toHaveLength(9);
  });
});
