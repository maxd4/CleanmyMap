import { describe,expect,it } from "vitest";
import { projectEconomyVisualGrades } from "./economy-badge-grades";
describe("V3 badge grade projection",()=>{
  it("does not mistake reward thresholds for new visual grades",()=>{
    const p=projectEconomyVisualGrades("participation","participation",2);
    expect(p.current).toMatchObject({threshold:1,rank:1,label:"Premier pas"});
    expect(p.next).toMatchObject({threshold:3,rank:2,label:"Engagement"});
    expect(p.previous).toEqual([]);
  });
  it("starts locked, uses a separate identity per mission and continues without a grade cap",()=>{
    expect(projectEconomyVisualGrades("regularity","regularity",0).current).toBeNull();
    expect(projectEconomyVisualGrades("regularity","regularity",12).current).toMatchObject({rank:4,threshold:12});
    expect(projectEconomyVisualGrades("participation","participation",12).current?.id).not.toBe(projectEconomyVisualGrades("regularity","regularity",12).current?.id);
    expect(projectEconomyVisualGrades("organisation","organisation",36).current).toMatchObject({rank:7,threshold:36,label:"Opale 2"});
  });
  it("rejects unknown identities and invalid counters",()=>{
    expect(()=>projectEconomyVisualGrades("unknown","participation",1)).toThrow();
    expect(()=>projectEconomyVisualGrades("regularity","learning",12)).toThrow();
    expect(()=>projectEconomyVisualGrades("participation","participation",-1)).toThrow();
  });
});
