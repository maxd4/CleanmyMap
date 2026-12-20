"use client";
import { OrganizationCollectionDistribution } from "./organization-collection-distribution";
import { useEffect, useState } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import { OrganizationTeamPanel } from "@/components/pilotage/organization-team-panel";
import { OrganizationCollectionsPanel } from "@/components/pilotage/organization-collections-panel";
import { OrganizationCollectionParticipation } from "@/components/pilotage/organization-collection-participation";
import { ActionCreationShell } from "@/components/actions/action-creation-shell";
import type { ActionCreationShellProps } from "@/components/actions/action-creation-shell.types";
import { OrganizationEnvironmentalReports } from "@/components/pilotage/organization-environmental-reports";
import { OrganizationDirectoryProfile } from "@/components/pilotage/organization-directory-profile";
import { OrganizationRseReportsPanel } from "@/components/pilotage/organization-rse-reports-panel";
import { OrganizationOverviewPanel } from "@/components/pilotage/organization-overview-panel";
import { OrganizationCampaignsPanel } from "@/components/pilotage/organization-campaigns-panel";
import { organizationMembershipListSchema, organizationWorkspaceSchema, type OrganizationMembership, type OrganizationWorkspace } from "@/lib/organizations/contracts";
import { EnterpriseOpportunitiesPanel } from "@/components/pilotage/enterprise-opportunities-panel";
import { EnterpriseCommunicationPanel } from "@/components/pilotage/enterprise-communication-panel";

type ActionCreationContext = Pick<ActionCreationShellProps,
  "actorNameOptions" | "defaultActorName" | "isAuthenticated" | "userMetadata" | "countryCode" |
  "duplicateFromActionId" |
  "territoryPreference" | "signInHref" | "signUpHref" | "localDevAuth" | "sectionsEnabled" |
  "initialPanel" | "initialSection" | "initialSubsection" | "initialTab" | "initialSpace" | "tabSearchParams"
>;

async function json(url: string, init?: RequestInit) {
  const res = await fetch(url,{...init,cache:"no-store"});
  if (!res.ok) throw new Error("Données indisponibles ou accès modifié.");
  return res.json();
}
function post(command: Record<string,unknown>) {
  return json("/api/organizations",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...command,requestId:crypto.randomUUID()})});
}
export function EnterpriseOrganizationWorkspace({locale="fr",actionCreationContext=null,initialOrganizationId}:{locale?:"fr"|"en";actionCreationContext?:ActionCreationContext|null;initialOrganizationId?:string}) {
  const isEn=locale==="en";
  const roleLabels={owner:isEn?"Owner":"Responsable",manager:isEn?"Manager":"Gestionnaire",site_manager:isEn?"Site manager":"Gestionnaire de site",member:isEn?"Member":"Membre"};
  const ui=isEn?{
    organizations:"My organizations",rights:"Access relies on verified membership, independent of the active role.",loading:"Loading…",empty:"No active membership or invitation.",onboarding:"Introduce your organization",invitation:"invitation",accept:"Accept",decline:"Decline",organization:"Organization",select:"Select",refresh:"Refresh",unavailable:"Could not load organizations.",scopeUnavailable:"Organization scope unavailable.",changed:"Change refused or state changed. Refresh and try again.",team:"My team",noMembers:"No active members.",partial:"Partial list.",inviteEmail:"Collaborator email",role:"Role",site:"Site",choose:"Choose",invite:"Invite",revoke:"Revoke",leave:"Leave organization",transfer:"Transfer responsibility to",activeManager:"Active manager",newSite:"New location",add:"Add",rename:"Rename",archive:"Archive",central:"Central",actions:"Linked actions",prepare:"Prepare a collection",noActions:"No actions on this page.",previous:"Previous",next:"Next",eligibleAction:"Eligible action",link:"Link",campaigns:"Campaigns",activate:"Activate",complete:"Complete",archiveCampaign:"Archive",editCampaign:"Edit",saveCampaign:"Save campaign",cancel:"Cancel",campaignName:"Name",target:"Optional target",periodHint:"Uses the report dates below.",createDraft:"Create draft",all:"All",addCampaignAction:"Add to campaign",report:"Private report",completedOnly:"Eligible completed actions only. Participation totals do not count unique people.",siteReport:"Report location",allSites:"All locations",from:"From",to:"To",calculate:"Calculate",export:"Export CSV",reportUnavailable:"Report unavailable or scope invalid.",unknown:"Not reported",duration:"Action duration (min)",weight:"Reported mass (kg)",participations:"Participations",butts:"Cigarette butts",actionsCount:"Actions",expire:"expires"
  }:{
    organizations:"Mes organisations",rights:"Les droits reposent sur une adhésion vérifiée, indépendamment du rôle actif.",loading:"Chargement…",empty:"Aucune adhésion active ou invitation.",onboarding:"Présenter votre structure",invitation:"invitation",accept:"Accepter",decline:"Refuser",organization:"Organisation",select:"Sélectionner",refresh:"Actualiser",unavailable:"Impossible de charger les organisations.",scopeUnavailable:"Périmètre indisponible.",changed:"Modification refusée ou état modifié. Actualisez avant de réessayer.",team:"Mon équipe",noMembers:"Aucun membre actif.",partial:"Liste partielle.",inviteEmail:"Courriel du collaborateur",role:"Rôle",site:"Site",choose:"Choisir",invite:"Inviter",revoke:"Révoquer",leave:"Quitter l’organisation",transfer:"Transférer la responsabilité à",activeManager:"Gestionnaire actif",newSite:"Nouvel établissement",add:"Ajouter",rename:"Renommer",archive:"Archiver",central:"Central",actions:"Actions rattachées",prepare:"Préparer une collecte",noActions:"Aucune action sur cette page.",previous:"Précédent",next:"Suivant",eligibleAction:"Action admissible",link:"Rattacher",campaigns:"Campagnes",activate:"Activer",complete:"Terminer",archiveCampaign:"Archiver",editCampaign:"Modifier",saveCampaign:"Enregistrer la campagne",cancel:"Annuler",campaignName:"Nom",target:"Objectif facultatif",periodHint:"Utilise les dates sélectionnées dans le bilan ci-dessous.",createDraft:"Créer un brouillon",all:"Toutes",addCampaignAction:"Ajouter à la campagne",report:"Bilan privé",completedOnly:"Actions terminées admissibles uniquement. Les participations ne sont pas des personnes uniques.",siteReport:"Établissement du bilan",allSites:"Tous les établissements",from:"Du",to:"Au",calculate:"Calculer",export:"Exporter CSV",reportUnavailable:"Bilan indisponible ou périmètre invalide.",unknown:"Non renseigné",duration:"Durée des actions (min)",weight:"Masse déclarée (kg)",participations:"Participations",butts:"Mégots",actionsCount:"Actions",expire:"expire le"
  };
  const [memberships,setMemberships]=useState<OrganizationMembership[]>([]);
  const [selected,setSelected]=useState("");
  const [workspace,setWorkspace]=useState<OrganizationWorkspace|null>(null);
  const [workspaceScope,setWorkspaceScope]=useState("");
  const [offset,setOffset]=useState(0);
  const [refresh,setRefresh]=useState(0);
  const [reportRevision,setReportRevision]=useState(0);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [siteName,setSiteName]=useState("");
  const [siteEditId,setSiteEditId]=useState("");
  const [siteId,setSiteId]=useState("");
  const [from,setFrom]=useState("");
  const [to,setTo]=useState("");
  const [campaignId,setCampaignId]=useState("");
  const [creatingCollection,setCreatingCollection]=useState(false);
  const [duplicateActionId,setDuplicateActionId]=useState("");
  const [managingActionId,setManagingActionId]=useState("");
  const [dayActionId,setDayActionId]=useState("");
  const [actionId,setActionId]=useState("");
  const [activeTab,setActiveTab]=useState<"overview"|"team"|"collections"|"sites"|"campaigns"|"reports"|"opportunities"|"communication"|"engagements">("team");

  useEffect(()=>{
    const controller=new AbortController();
    Promise.resolve().then(()=>{
      if(!controller.signal.aborted)setLoading(true);
      return json("/api/organizations",{signal:controller.signal});
    }).then(data=>{
      if(controller.signal.aborted)return;
      const rows=organizationMembershipListSchema.parse(data.memberships);
      setMemberships(rows);
      setSelected(prev=>rows.some(row=>row.organization_id===prev&&row.state==="active")?prev:rows.some(row=>row.organization_id===initialOrganizationId&&row.state==="active")?initialOrganizationId??"":rows.find(row=>row.state==="active")?.organization_id??"");
      setError("");
    }).catch(()=>{if(!controller.signal.aborted){setMemberships([]);setSelected("");setError(ui.unavailable);}})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[refresh,ui.unavailable,initialOrganizationId]);
  useEffect(()=>{
    const controller=new AbortController();
    const scope=`${selected}|${offset}|${refresh}`;
    if(!selected)return;
    json("/api/organizations?organizationId="+encodeURIComponent(selected)+"&offset="+offset,{signal:controller.signal}).then(data=>{
      if(!controller.signal.aborted){setWorkspace(organizationWorkspaceSchema.parse(data.workspace));setWorkspaceScope(scope);}
    }).catch(()=>{if(!controller.signal.aborted){setWorkspace(null);setWorkspaceScope("");setError(ui.scopeUnavailable);}});
    return()=>controller.abort();
  },[selected,offset,refresh,ui.scopeUnavailable]);
  async function mutate(organizationId:string,command:Record<string,unknown>){
    setBusy(true);setError("");setWorkspace(null);
    try{await post({organizationId,...command});setRefresh(value=>value+1);}
    catch{setError(ui.changed);}
    finally{setBusy(false);}
  }
  return <div className="space-y-4">
    <CmmCard className="space-y-3"><h2 className="font-bold">{ui.organizations}</h2>
      <p>{ui.rights}</p>
      {loading?<p role="status">{ui.loading}</p>:memberships.length===0?<p>{ui.empty} <a href="/partners/onboarding">{ui.onboarding}</a>.</p>:null}
      {memberships.filter(m=>m.state==="pending").map(m=><div key={m.membership_id}><p>{m.organization_name} : {ui.invitation} ({roleLabels[m.member_role]})</p><button disabled={busy} onClick={()=>void mutate(m.organization_id,{operation:"accept",membershipId:m.membership_id})}>{ui.accept}</button>{" · "}<button disabled={busy} onClick={()=>void mutate(m.organization_id,{operation:"decline",membershipId:m.membership_id})}>{ui.decline}</button></div>)}
      <label>{ui.organization} <select disabled={busy} value={selected} onChange={e=>{setWorkspace(null);setSiteId("");setSiteEditId("");setSiteName("");setCampaignId("");setFrom("");setTo("");setActionId("");setCreatingCollection(false);setManagingActionId("");setOffset(0);setActiveTab("team");setSelected(e.target.value);}}><option value="">{ui.select}</option>{memberships.filter(m=>m.state==="active").map(m=><option key={m.organization_id} value={m.organization_id}>{m.organization_name}</option>)}</select></label>
      <button disabled={busy} onClick={()=>{setWorkspace(null);setRefresh(v=>v+1);}}>{ui.refresh}</button>
      {error?<p role="alert">{error}</p>:null}
    </CmmCard>
    {workspace&&workspace.id===selected&&workspaceScope.startsWith(`${selected}|${offset}|`)?<><CmmCard className="space-y-3"><h2 className="font-bold">{workspace.name}</h2><p>{roleLabels[workspace.role]}</p>
      <OrganizationDirectoryProfile key={selected} organizationId={selected} locale={locale} canManage={workspace.role==="owner"||workspace.role==="manager"} /></CmmCard>
      <div role="tablist" aria-label={isEn?"Organization workspace":"Espace organisation"} className="flex flex-wrap gap-2">
        {([["team",isEn?"Team":"Équipe"],["collections",isEn?"Collections":"Collectes"],["sites",isEn?"Locations":"Établissements"],["campaigns",isEn?"Campaigns":"Campagnes"],["reports",isEn?"Impact reports":"Bilans RSE"],["engagements",isEn?"Environmental commitments":"Engagements environnementaux"],["opportunities",isEn?"Opportunities":"Opportunités"],["communication","Communication"],["overview",isEn?"Overview":"Vue d’ensemble"]] as const).map(([id,label])=><button key={id} type="button" role="tab" id={`enterprise-tab-${id}`} aria-controls={`enterprise-panel-${id}`} aria-selected={activeTab===id} tabIndex={activeTab===id?0:-1} onClick={()=>setActiveTab(id)} onKeyDown={event=>{const ids=["team","collections","sites","campaigns","reports","engagements","opportunities","communication","overview"] as const;let index=ids.indexOf(id);if(event.key==="Home")index=0;else if(event.key==="End")index=ids.length-1;else if(event.key==="ArrowRight"||event.key==="ArrowDown")index=(index+1)%ids.length;else if(event.key==="ArrowLeft"||event.key==="ArrowUp")index=(index+ids.length-1)%ids.length;else return;event.preventDefault();const target=ids[index];setActiveTab(target);event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`#enterprise-tab-${target}`)?.focus();}}>{label}</button>)}
      </div>
      <section role="tabpanel" id="enterprise-panel-overview" aria-labelledby="enterprise-tab-overview" hidden={activeTab!=="overview"}>
        {activeTab==="overview"?<OrganizationOverviewPanel active organizationId={selected} workspace={workspace} locale={locale} onOpen={setActiveTab} />:null}
      </section>
      <section role="tabpanel" id="enterprise-panel-team" aria-labelledby="enterprise-tab-team" hidden={activeTab!=="team"}>
        {activeTab==="team"?<OrganizationTeamPanel workspace={workspace} locale={locale} busy={busy} onMutate={(organizationId,command)=>void mutate(organizationId,command)} />:null}
      </section>
      <section role="tabpanel" id="enterprise-panel-sites" aria-labelledby="enterprise-tab-sites" hidden={activeTab!=="sites"}>
      {activeTab === "sites" ? <>
      {workspace.role==="owner"||workspace.role==="manager"?<form onSubmit={e=>{e.preventDefault();void mutate(selected,{operation:"site",siteId:null,name:siteName,archive:false});}}><label>{ui.newSite} <input value={siteName} required maxLength={120} onChange={e=>setSiteName(e.target.value)}/></label><button disabled={busy}>{ui.add}</button></form>:null}
      <ul>{workspace.sites.map(s=><li key={s.id}>{s.name}{s.archived_at?" (archivé)":""}</li>)}</ul>
      {workspace.role==="owner"||workspace.role==="manager"?<div className="flex flex-wrap items-end gap-2"><label>{ui.site} <select value={siteEditId} onChange={e=>setSiteEditId(e.target.value)}><option value="">{ui.choose}</option>{workspace.sites.filter(s=>!s.archived_at).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label><label>{ui.rename} <input value={siteName} maxLength={120} onChange={e=>setSiteName(e.target.value)}/></label><button disabled={busy||!siteEditId||!siteName.trim()} onClick={()=>void mutate(selected,{operation:"site",siteId:siteEditId,name:siteName,archive:false})}>{ui.rename}</button><button disabled={busy||!siteEditId} onClick={()=>void mutate(selected,{operation:"site",siteId:siteEditId,name:workspace.sites.find(site=>site.id===siteEditId)?.name??ui.newSite,archive:true})}>{ui.archive}</button></div>:null}
      </> : null}
      </section>
      <section role="tabpanel" id="enterprise-panel-collections" aria-labelledby="enterprise-tab-collections" hidden={activeTab!=="collections"}>
    {activeTab === "collections" ? <>
    <OrganizationCollectionsPanel workspace={workspace} locale={locale} busy={busy} offset={offset} onPage={(direction)=>{setWorkspace(null);setOffset(value=>direction==="previous"?Math.max(0,value-100):value+100);}} onCreateAction={()=>{setDayActionId("");setManagingActionId("");setDuplicateActionId("");setCreatingCollection(true);}} onDuplicateAction={(actionId)=>{setDayActionId("");setManagingActionId("");setDuplicateActionId(actionId);setCreatingCollection(true);}} onManageAction={(actionId)=>{setDayActionId("");setCreatingCollection(false);setManagingActionId(actionId);}} onDayAction={(actionId)=>{setCreatingCollection(false);setManagingActionId("");setDayActionId(actionId);}} onDetachAction={(actionId,linkSiteId)=>void mutate(selected,{operation:"detach_action",actionId,siteId:linkSiteId})} onMoveAction={(actionId,linkSiteId)=>void mutate(selected,{operation:"move_action",actionId,siteId:linkSiteId})} />
    {creatingCollection&&workspace.role!=="member"&&actionCreationContext?<CmmCard className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">{isEn?"Prepare an organization collection":"Préparer une collecte de l’organisation"}</h2><button type="button" disabled={busy} onClick={()=>{setCreatingCollection(false);setDuplicateActionId("");setWorkspace(null);setRefresh(value=>value+1);}}>{ui.cancel}</button></div><ActionCreationShell {...actionCreationContext} duplicateFromActionId={duplicateActionId || actionCreationContext.duplicateFromActionId} navigationMode="embedded" onActionCreated={()=>setRefresh(value=>value+1)} organizationLink={{organizationId:workspace.id,siteId:workspace.role==="site_manager"?workspace.site_id:siteId||null,organizationName:workspace.name}} /></CmmCard>:null}
    {managingActionId&&actionCreationContext?<CmmCard className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">{isEn?"Manage organization collection":"Gérer la collecte de l’organisation"}</h2><button type="button" disabled={busy} onClick={()=>setManagingActionId("")}>{ui.cancel}</button></div><ActionCreationShell {...actionCreationContext} navigationMode="embedded" initialActionId={managingActionId} organizationLink={{organizationId:workspace.id,siteId:workspace.actions.find(action=>action.id===managingActionId)?.site_id??null,organizationName:workspace.name}} initialTab={workspace.actions.find(action=>action.id===managingActionId)?.action_phase?.startsWith("post_action")||workspace.actions.find(action=>action.id===managingActionId)?.status==="completed"?"after":"before"} /></CmmCard>:null}
    {dayActionId&&actionCreationContext?<CmmCard className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold">{isEn?"Day of action":"Jour J"}</h2><button type="button" disabled={busy} onClick={()=>setDayActionId("")}>{ui.cancel}</button></div><ActionCreationShell {...actionCreationContext} navigationMode="embedded" initialActionId={dayActionId} initialSpace="day" /></CmmCard>:null}
    {activeTab==="collections"?<OrganizationCollectionParticipation workspace={workspace} locale={locale} />:null}
    {workspace.role!=="member"?<CmmCard className="space-y-3">
      <form onSubmit={e=>{e.preventDefault();void mutate(selected,{operation:"link_action",actionId,siteId:workspace.role==="site_manager"?workspace.site_id:siteId||null});}}>
      <label>{ui.eligibleAction} <select required value={actionId} onChange={e=>setActionId(e.target.value)}><option value="">{ui.choose}</option>{workspace.link_candidates.map(a=><option key={a.id} value={a.id}>{a.title} ({a.action_date})</option>)}</select></label>
      {workspace.role!=="site_manager"?<label>{ui.site} <select value={siteId} onChange={e=>setSiteId(e.target.value)}><option value="">{ui.central}</option>{workspace.sites.filter(s=>!s.archived_at).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>:null}
      <button disabled={busy||!actionId}>{ui.link}</button></form>{workspace.candidates_has_more?<p>{ui.partial}</p>:null}
    </CmmCard>:null}
    </> : null}
      </section>
      <section role="tabpanel" id="enterprise-panel-campaigns" aria-labelledby="enterprise-tab-campaigns" hidden={activeTab!=="campaigns"}>
        {activeTab === "campaigns" ? <OrganizationCampaignsPanel workspace={workspace} locale={locale} busy={busy} onMutate={(organizationId,command)=>void mutate(organizationId,command)} /> : null}
      </section>
      <section role="tabpanel" id="enterprise-panel-engagements" aria-labelledby="enterprise-tab-engagements" hidden={activeTab!=="engagements"}>
        {activeTab==="engagements" && (workspace.role==="owner" || workspace.role==="manager")
          ? <OrganizationEnvironmentalReports key={selected} organizationId={selected} locale={locale} canManage />
          : activeTab==="engagements" ? <p role="status">{isEn?"Organization-wide commitments require an organization manager.":"Les engagements de l’organisation entière sont réservés aux responsables habilités."}</p> : null}
      </section>
      <section role="tabpanel" id="enterprise-panel-reports" aria-labelledby="enterprise-tab-reports" hidden={activeTab!=="reports"}>
        {activeTab === "reports" && (workspace.role === "owner" || workspace.role === "manager") && <OrganizationCollectionDistribution key={selected} organizationId={selected} locale={locale} />}
        {activeTab === "reports" && <OrganizationEnvironmentalReports key={selected + ":" + reportRevision} organizationId={selected} locale={locale} canManage={workspace.role === "owner" || workspace.role === "manager"} />}
        {activeTab === "reports" ? <OrganizationRseReportsPanel key={`${selected}|${workspace.site_id ?? ""}`} locale={locale} active organizationId={selected} workspace={workspace} siteId={siteId} onSiteChange={setSiteId} campaignId={campaignId} onCampaignChange={setCampaignId} from={from} onFromChange={setFrom} to={to} onToChange={setTo} onImpactDraft={()=>setReportRevision(v=>v+1)} /> : null}
      </section><section role="tabpanel" id="enterprise-panel-opportunities" aria-labelledby="enterprise-tab-opportunities" hidden={activeTab!=="opportunities"}>{activeTab === "opportunities" ? <EnterpriseOpportunitiesPanel locale={locale} /> : null}</section><section role="tabpanel" id="enterprise-panel-communication" aria-labelledby="enterprise-tab-communication" hidden={activeTab!=="communication"}>{activeTab === "communication" ? <EnterpriseCommunicationPanel workspace={workspace} locale={locale} onOpenReports={() => setActiveTab("reports")} /> : null}</section></>:null}
  </div>;
}
