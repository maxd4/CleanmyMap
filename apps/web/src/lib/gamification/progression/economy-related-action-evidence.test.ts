import { describe,expect,it } from "vitest";
import { buildRelatedActionEconomyProofs } from "./economy-related-action-evidence";
const a={id:"a",action_date:"2026-01-03",created_at:"2026-01-01",status:"approved",action_phase:"post_action_complete",data_provenance:"real",moderation_visibility:"visible"};
const input={userId:"u",actions:[a],participants:[{id:"p",action_id:"a"}],geometryFacts:[{mechanicId:"cartography",eventType:"verified_geometry_contribution",sourceTable:"action_geometry_contributions",sourceId:"a",occurredOn:"2026-01-04",metadata:{actionId:"a"}}]};
describe("economy proof independent of organizer relationship",()=>{
  it("includes attendance and accepted trace on someone else's final action",()=>{
    expect(buildRelatedActionEconomyProofs(input)).toEqual([
      {ownerId:"u",family:"participation",sourceId:"p",actionId:"a",occurredOn:"2026-01-03"},
      {ownerId:"u",family:"cartography",sourceId:"a",actionId:"a",occurredOn:"2026-01-03"},
    ]);
  });
  it("excludes hidden, demo, draft and pending actions",()=>{
    for(const override of [{moderation_visibility:"hidden"},{data_provenance:"demo"},{action_phase:"pre_action"},{status:"pending"}]){
      expect(buildRelatedActionEconomyProofs({...input,actions:[{...a,...override}]})).toEqual([]);
    }
  });
  it("does not interpret missing related action as a negative fact",()=>{
    expect(()=>buildRelatedActionEconomyProofs({...input,actions:[]})).toThrow("Missing related action");
  });
  it("falls back to created_at when action_date is null and rejects malformed inputs",()=>{
    const noDate={...a,action_date:null};
    expect(buildRelatedActionEconomyProofs({...input,actions:[noDate]})).toEqual([
      {ownerId:"u",family:"participation",sourceId:"p",actionId:"a",occurredOn:"2026-01-01"},
      {ownerId:"u",family:"cartography",sourceId:"a",actionId:"a",occurredOn:"2026-01-01"},
    ]);
    expect(()=>buildRelatedActionEconomyProofs({...input,participants:[{id:"",action_id:"a"}]})).toThrow("Malformed participation evidence");
    expect(()=>buildRelatedActionEconomyProofs({...input,geometryFacts:[{mechanicId:"other",eventType:"verified_geometry_contribution",sourceTable:"action_geometry_contributions",sourceId:"a",occurredOn:"2026-01-04",metadata:{actionId:"a"}}]})).toThrow("Malformed geometry evidence");
  });
});
