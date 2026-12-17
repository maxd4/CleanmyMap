import { describe, expect, it } from "vitest";
import { buildEconomyFacts, ECONOMY_GLOBAL_FAMILIES, type EconomyProof, type EconomySnapshot } from "./economy-facts";
const proof=(sourceId:string,occurredOn:string,family:EconomyProof["family"]="participation"):EconomyProof=>({ownerId:"u",family,sourceId,actionId:sourceId,occurredOn});
const snapshot=(proofs:EconomyProof[]):EconomySnapshot=>({ownerId:"u",completeFamilies:ECONOMY_GLOBAL_FAMILIES,disabledFamilies:[],proofs});
describe("economy facts from qualified sources",()=>{
  it("recognizes first attendance and a later nonconsecutive month",()=>{
    const result=buildEconomyFacts("u",snapshot([proof("a","2026-01-01"),proof("b","2026-03-01")]));
    expect(result.facts.reduce((sum,f)=>sum+f.xpAwarded,0)).toBe(3);
    expect(result.progressions.find(f=>f.family==="regularity")?.count).toBe(2);
  });
  it("credits one base for dual role and dedupes duplicate proofs",()=>{
    const p=proof("a","2026-01-01");
    const o={...p,family:"organisation" as const,organizerCount:2};
    const result=buildEconomyFacts("u",snapshot([p,o,p]));
    expect(result.facts.filter(f=>f.sourceId==="terrain:a")).toHaveLength(1);
    expect(result.facts.find(f=>f.sourceId==="terrain:a")?.xpAwarded).toBe(0.75);
    expect(result.facts.reduce((sum,f)=>sum+f.xpAwarded,0)).toBe(2);
    expect(result).toEqual(buildEconomyFacts("u",snapshot([o,p])));
  });
  it("does not turn disabled learning into an empty proof",()=>{
    const disabled={...snapshot([]),completeFamilies:ECONOMY_GLOBAL_FAMILIES.filter(f=>f!=="learning"),disabledFamilies:["learning"] as const};
    expect(buildEconomyFacts("u",disabled).progressions.some(f=>f.family==="learning")).toBe(false);
    expect(()=>buildEconomyFacts("u",{...disabled,proofs:[proof("q","2026-01-01","learning")]})).toThrow();
  });
  it("fails closed for missing, foreign, invalid or conflicting proof",()=>{
    const p=proof("a","2026-01-01");
    expect(()=>buildEconomyFacts("u",{...snapshot([]),completeFamilies:[]})).toThrow();
    expect(()=>buildEconomyFacts("u",snapshot([{...p,ownerId:"v"}]))).toThrow();
    expect(()=>buildEconomyFacts("u",snapshot([{...p,occurredOn:"2026-02-31"}]))).toThrow();
    expect(()=>buildEconomyFacts("u",snapshot([p,{...p,occurredOn:"2026-02-01"}]))).toThrow();
  });
  it("keeps stable tier identities and retracts them on proof removal",()=>{
    const a=proof("a","2026-01-01"), b=proof("b","2026-02-01");
    const x=buildEconomyFacts("u",snapshot([a,b]));
    const y=buildEconomyFacts("u",snapshot([b]));
    expect(x.facts.find(f=>f.sourceId==="participation:tier:1")?.sourceId).toBe(y.facts.find(f=>f.sourceId==="participation:tier:1")?.sourceId);
    expect(y.facts.some(f=>f.sourceId==="participation:tier:2")).toBe(false);
  });
  it("enforces actionId, organizerCount, invalid disabled family and deterministic date ordering",()=>{
    expect(()=>buildEconomyFacts("u",{...snapshot([]),disabledFamilies:["participation" as never]})).toThrow("Invalid disabled family");
    expect(()=>buildEconomyFacts("u",snapshot([{ownerId:"u",family:"participation",sourceId:"p1",occurredOn:"2026-01-01"}]))).toThrow("Missing action identity");
    expect(()=>buildEconomyFacts("u",snapshot([{ownerId:"u",family:"organisation",sourceId:"o1",actionId:"a1",occurredOn:"2026-01-01",organizerCount:0}]))).toThrow("Invalid organizer proof");
    const sameDay = buildEconomyFacts("u",snapshot([proof("b","2026-01-01"),proof("a","2026-01-01")]));
    expect(sameDay.facts.find(f=>f.sourceId==="participation:tier:1")?.metadata.proofId).toBe("a");
  });
});
