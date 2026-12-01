import { describe, expect, it } from "vitest";
import { badgeGradeLabel, badgeMaterial, getBadgeVisualIdentity, PROGRESSION_VISUALS, SPECIALIZATION_VISUALS, COLLECTION_VISUALS, IMPACT_VISUALS, TERRITORIAL_VISUALS, MILESTONE_VISUALS } from "./badge-visual-identity";

describe("badge mission identity and grade separation", () => {
  it("defines 33 distinct evolving scale/mission pairs", () => {
    const values=[...Object.values(PROGRESSION_VISUALS),...Object.values(SPECIALIZATION_VISUALS),...Object.values(COLLECTION_VISUALS),...Object.values(IMPACT_VISUALS),...Object.values(TERRITORIAL_VISUALS)];
    expect(values).toHaveLength(33);
    expect(new Set(values.map(v=>v.scale+":"+v.icon)).size).toBe(33);
    expect(values.filter(v=>v.scale==="gem")).toHaveLength(5);
    expect(values.filter(v=>v.scale==="participant")).toHaveLength(7);
    expect(values.filter(v=>v.scale==="collection")).toHaveLength(10);
  });
  it("keeps all 25 one-shot identities and fails closed for unknown identifiers", () => {
    expect(Object.keys(MILESTONE_VISUALS)).toHaveLength(25);
    expect(getBadgeVisualIdentity("constructor")).toBeNull();
    expect(getBadgeVisualIdentity("unknown")).toBeNull();
    expect(getBadgeVisualIdentity("terrain_specialization:cigarette_butts")).toEqual({scale:"participant",icon:"cigarette"});
    expect(getBadgeVisualIdentity("mohs_butts")).toEqual({scale:"mohs",icon:"cigarette"});
  });
  it("uses different grade namespaces from Mohs without inventing rights", () => {
    expect(badgeGradeLabel("gem",1)).toBe("Jaspe");
    expect(badgeGradeLabel("gem",6)).toBe("Opale");
    expect(badgeGradeLabel("gem",7)).toBe("Opale 2");
    expect(badgeGradeLabel("collection",3)).toBe("Grade 3");
    expect(()=>badgeGradeLabel("mohs",2)).toThrow();
    expect(()=>badgeGradeLabel("participant",0)).toThrow();
  });
  it("preserves actual thematic materials and sports medals",()=>{
    expect(badgeMaterial(6,false)).toBe("locked");
    expect(badgeMaterial(1,true)).toBe("stone");
    expect(badgeMaterial(100,true)).toBe("opal");
    expect(badgeMaterial(4,true,"organisation")).toBe("ruby");
    expect(badgeMaterial(3,true,"mohs_butts")).toBe("calcite");
    expect(badgeMaterial(10,true,"mohs_waste")).toBe("diamond");
    expect(badgeMaterial(undefined,true,"spogomi_points_gold")).toBe("gold");
    expect(badgeMaterial(undefined,true,"spogomi_points_silver")).toBe("silver");
  });
});
