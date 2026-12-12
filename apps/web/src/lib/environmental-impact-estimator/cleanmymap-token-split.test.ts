import { describe, expect, it } from "vitest";
import { splitFromCounters, splitFromPercentages, sumTokenSplits, tokenTotal } from "./cleanmymap-token-split";
const counters={inputTotal:1000,inputUncached:300,cacheRead:600,cacheWrite:100,outputTotal:100,logicalTotal:1100};
describe("exclusive token categories",()=>{
 it("treats writes as prefill",()=>expect(splitFromCounters(counters)).toEqual({processed:400,read:600,output:100}));
 it("preserves known cache reads when writes are unknown",()=>expect(splitFromCounters({...counters,cacheWrite:null})).toEqual({processed:400,read:600,output:100}));
 it("does not turn unknown into zero",()=>expect(splitFromCounters({...counters,cacheRead:null})).toBeNull());
 it("rejects inconsistent counters",()=>{expect(()=>splitFromCounters({...counters,cacheRead:1001})).toThrow();expect(()=>splitFromCounters({...counters,logicalTotal:1099})).toThrow();expect(()=>splitFromCounters({...counters,cacheWrite:200})).toThrow();});
 it("conserves a billion tokens",()=>expect(splitFromPercentages(1e9,98.35,.30)).toEqual({processed:13500000,read:983500000,output:3000000}));
 it("conserves small and maximum safe integers",()=>{for(const t of [0,1,2,17,Number.MAX_SAFE_INTEGER])expect(tokenTotal(splitFromPercentages(t,33.3,66.7))).toBe(t);});
 it("rejects invalid percentages and unsafe totals",()=>{expect(()=>splitFromPercentages(100,99,2)).toThrow();expect(()=>splitFromPercentages(100,-1,0)).toThrow();expect(()=>sumTokenSplits([{processed:Number.MAX_SAFE_INTEGER,read:0,output:0},{processed:1,read:0,output:0}])).toThrow();});
});
