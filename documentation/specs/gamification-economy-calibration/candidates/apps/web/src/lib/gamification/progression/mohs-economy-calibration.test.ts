import { describe, expect, it } from "vitest";
import { getMohsGradeInfo, getMohsThresholds, buildMohsThresholdAwards, MOHS_MAX_XP } from "./mohs-progression";
describe("candidate monthly impact marks", () => {
  it("recognizes first 5 kg / 500 butts, not absence", () => {
    expect(getMohsThresholds("waste",0)).toEqual([]);
    expect(getMohsThresholds("butts",499)).toEqual([]);
    expect(getMohsGradeInfo(5,"waste")).toMatchObject({current:{grade:2},next:{grade:3},remainingForNext:5});
    expect(getMohsGradeInfo(500,"butts")).toMatchObject({current:{grade:2},next:{grade:3},remainingForNext:500});
  });
  it("handles non-uniform steps and finite caps", () => {
    expect(getMohsGradeInfo(15,"waste")).toMatchObject({current:{grade:3},progressPct:50,nextThreshold:20});
    expect(getMohsGradeInfo(180,"waste")).toMatchObject({current:{grade:10},next:null,nextXp:0});
    expect(getMohsThresholds("butts",1e9).reduce((sum,t)=>sum+t.xp,0)).toBe(MOHS_MAX_XP);
  });
  it("preserves stable grade IDs and dates across replay", () => {
    const input=[{occurredOn:"2026-02-01",wasteValue:5,buttsValue:500},{occurredOn:"2026-01-01",wasteValue:5,buttsValue:500}];
    const awards=buildMohsThresholdAwards(input);
    expect(awards).toHaveLength(4);
    expect(awards).toEqual(buildMohsThresholdAwards([...input].reverse()));
    expect(awards.find(a=>a.sourceId==="mohs:waste:grade:2")?.occurredOn).toBe("2026-01-01");
    expect(awards.find(a=>a.sourceId==="mohs:butts:grade:3")?.occurredOn).toBe("2026-02-01");
  });
});
