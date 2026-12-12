import { describe, expect, it } from "vitest";
import { estimateCacheGpuEnergy, projectCacheEnergy } from "./cleanmymap-cache-energy";
import { estimateUnsplitTokens, projectRegionalCacheEnergy } from "./cleanmymap-cache-regional";
const calc = (processed:number, read:number, output:number, requests:number|null=1) => estimateCacheGpuEnergy({split:{processed,read,output},requests,assumedContext:68000});
describe("cache-aware exploratory energy",()=>{
  it("reproduces the cached Table 8 example",()=>{const r=calc(5000,63000,247);expect(r.prefillJ).toBeCloseTo(88.8);expect(r.attentionJ).toBeCloseTo(573.8);expect(r.generationJ).toBeCloseTo(6.1);expect(r.gpuJ).toBeCloseTo(668.7);});
  it("avoids recomputing the cached prefix but retains attention",()=>{expect(calc(68000,0,247).gpuJ).toBeCloseTo(1787.58);expect(calc(0,68000,247).gpuJ).toBeGreaterThan(0);});
  it("retains request interaction and avoids treating a period as one request",()=>{expect(calc(10000,126000,494,2).gpuJ).toBeCloseTo(1337.4);expect(calc(10000,126000,494,1).gpuJ).toBeGreaterThan(1337.4);});
  it("qualifies unknown request counts and extrapolations",()=>{expect(calc(5000,63000,247,null).contextQualification).toBe("HYPOTHETICAL_REQUEST_COUNT");expect(calc(68001,0,247).outsideReference).toBe(true);});
  it("distinguishes no activity from an unmodelled cache-only operation",()=>{expect(calc(0,0,0,0).gpuJ).toBe(0);expect(calc(0,100,0).incompleteCacheOnly).toBe(true);expect(()=>calc(1,0,1,0)).toThrow();});
  it("requires infrastructure factors separately",()=>{expect(projectCacheEnergy(3600000,null,1.15).facilityEnergyKwh).toBeNull();expect(projectCacheEnergy(3600000,1.5,1.15).facilityEnergyKwh).toBeCloseTo(1.725);expect(()=>projectCacheEnergy(1,0.5,1)).toThrow();expect(()=>projectCacheEnergy(1,1,0)).toThrow();});
  it("keeps unknown region and water unknown",()=>{const r=projectRegionalCacheEnergy(3600000,{region:"UNKNOWN",gpuToIt:1,pue:1,wue:null});expect(r.operationalKgCo2e).toBeNull();expect(r.directWaterLiters).toBeNull();expect(r.indirectWaterLiters).toBeNull();expect(r.franceKgCo2e).toBeCloseTo(.02);expect(r.usaKgCo2e).toBeCloseTo(.35);});
  it("does not apply PUE twice or invent a French water factor",()=>{const r=projectRegionalCacheEnergy(3600000,{region:"FR",gpuToIt:2,pue:1.25,wue:.4});expect(r.operationalKgCo2e).toBeCloseTo(.05);expect(r.directWaterLiters).toBeCloseTo(.8);expect(r.indirectWaterLiters).toBeNull();});
  it("keeps historical unsplit reference independent of GPU multiplier",()=>{expect(estimateUnsplitTokens(1e9,"central",{region:"FR",gpuToIt:5,pue:1.15,wue:null}).facilityEnergyKwh).toBeCloseTo(345);});
});
