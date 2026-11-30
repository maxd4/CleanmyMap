import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCompleteGamificationRowsByIds } from "./gamification-evidence-pagination";
import type { EconomyProof } from "./economy-facts";
import type { GamificationSourceFact } from "./gamification-reconstruction";

type RelatedAction = {
  id: string; action_date: string | null; created_at: string;
  status: string; action_phase: string | null; data_provenance: string | null;
  moderation_visibility: string | null;
};
type Participant = { id: string; action_id: string };
export function buildRelatedActionEconomyProofs(input: {
  userId: string; actions: readonly RelatedAction[];
  participants: readonly Participant[]; geometryFacts: readonly GamificationSourceFact[];
}): EconomyProof[] {
  const actions=new Map(input.actions.map(a=>[a.id,a]));
  if(actions.size!==input.actions.length) throw new Error("Duplicate related action");
  const eligible=(actionId:string)=>{
    const a=actions.get(actionId);
    if(!a) throw new Error("Missing related action");
    return a.status==="approved" && a.action_phase==="post_action_complete" && a.data_provenance==="real" && a.moderation_visibility!=="hidden" ? a : null;
  };
  const make=(action:RelatedAction,family:"participation"|"cartography",sourceId:string):EconomyProof=>({
    ownerId:input.userId,family,sourceId,actionId:action.id,occurredOn:(action.action_date||action.created_at).slice(0,10),
  });
  const result:EconomyProof[]=[];
  for(const p of input.participants){
    if(!p.id||!p.action_id) throw new Error("Malformed participation evidence");
    const a=eligible(p.action_id);
    if(a) result.push(make(a,"participation",p.id));
  }
  for(const f of input.geometryFacts){
    if(f.mechanicId!=="cartography"||f.eventType!=="verified_geometry_contribution"||typeof f.metadata?.actionId!=="string"||!f.sourceId) throw new Error("Malformed geometry evidence");
    const a=eligible(f.metadata.actionId);
    if(a) result.push(make(a,"cartography",f.sourceId));
  }
  return result;
}

/** The inputs have already been loaded by the current user-scoped owners. */
export async function loadRelatedActionEconomyProofs(supabase:SupabaseClient,input:{
  userId:string; participants: readonly Participant[]; geometryFacts: readonly GamificationSourceFact[];
}):Promise<EconomyProof[]>{
  const ids=new Set<string>();
  for(const p of input.participants){
    if(!p.id||!p.action_id) throw new Error("Malformed participation evidence");
    ids.add(p.action_id);
  }
  for(const f of input.geometryFacts){
    const id=f.metadata?.actionId;
    if(typeof id!=="string"||!id) throw new Error("Missing geometry action");
    ids.add(id);
  }
  const actions=await loadCompleteGamificationRowsByIds<RelatedAction>("economy related actions",[...ids],(batch,from,to)=>
    supabase.from("actions").select("id,action_date,created_at,status,action_phase,data_provenance,moderation_visibility",{count:"exact"})
      .in("id",batch).order("id",{ascending:true}).range(from,to));
  if(actions.length!==ids.size||actions.some(a=>!ids.has(a.id))) throw new Error("Incomplete related actions");
  return buildRelatedActionEconomyProofs({...input,actions});
}
