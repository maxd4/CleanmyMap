"use client";

import Image from "next/image";
import type { CanonicalPublicEntityProjection } from "@/lib/partners/public-entity-projection";
import {
  EQUIPMENT_STATUS_LABELS,
  PARTICIPATION_MODALITY_LABELS,
  PARIS_ACTOR_CATEGORY_META,
  PARIS_ACTOR_ROLE_LABELS,
  PARIS_ECOSYSTEM_ROLE_LABELS,
  sanitizeAndDeduplicatePublicChannels,
} from "@/lib/partners/paris-cleanwalk-network";
import { getNetworkPublicAddress, getNetworkPublicLogo } from "@/lib/partners/public-network-identity-media";
import { VERIFIED_PRINCIPAL_LOCATIONS } from "./annuaire-geo-network.model";
import { PublicDirectoryDetails, DrawerSection } from "./public-directory-details";
import {
  PublicEntityHistory,
  PublicEntityRelations,
  PublicEvidenceLink,
  PublicEntityLink,
  institutionName,
  STATUS,
  type OpenPublicEntity,
} from "./public-entity-evidence";
import { PublicStructureContextPanel } from "./public-structure-context-panel";
import { ScheduledOperationDetails } from "./paris-network-scheduled-operation";
import { PublicWasteChain } from "./public-waste-chain";

type Props = {
  projection: CanonicalPublicEntityProjection;
  fr: boolean;
  onOpen?: OpenPublicEntity;
  selectedRelationId?: string | null;
};

export function PublicEntityDetails({ projection, fr, onOpen, selectedRelationId }: Props) {
  const identity = projection;
  const identityKey = projection.identity.networkActorId ?? projection.identity.annuaireEntryId;
  const logo = getNetworkPublicLogo(identityKey);
  const entry = projection.directoryEntry;
  return <div data-public-entity-details className="space-y-3 text-sm cmm-text-primary">
    {logo ? <Image src={logo.localPath} width={56} height={56} className="object-contain" alt={projection.identity.name} /> : null}
    {entry ? <PublicDirectoryDetails entry={{ ...entry, distanceKm: null }} fr={fr} structureContext={projection.structureContext} /> : null}
    <IdentityAndCapabilities projection={identity} fr={fr} />
    <TerritoryDetails projection={projection} fr={fr} />
    <OrganizationDetails projection={projection} fr={fr} onOpen={onOpen} />
    <ContactDetails projection={projection} fr={fr} />
    <EquipmentDetails projection={projection} fr={fr} />
    <PublicEntityRelations projection={projection} fr={fr} onOpen={onOpen} selectedRelationId={selectedRelationId} />
    <OperationsAndFunding projection={projection} fr={fr} />
    {!entry ? <PublicStructureContextPanel context={projection.structureContext} fr={fr} /> : null}
    <PublicWasteChain projection={projection} fr={fr} onOpen={onOpen} />
    <PublicEntityHistory projection={projection} fr={fr} />
    <SourcesAndEvidence projection={projection} fr={fr} />
  </div>;
}

function IdentityAndCapabilities({ projection, fr }: { projection: CanonicalPublicEntityProjection; fr: boolean }) {
  const { publicActor: actor, institution, directoryEntry: entry } = projection;
  const school = actor?.schoolProfile ?? (entry?.provenance === "editorial_seed" ? entry.schoolProfile : undefined);
  if (!actor && !institution && !school) return null;
  const lang = fr ? 0 : 1;
  return <DrawerSection title={fr ? "Identité et compétences" : "Identity and responsibilities"} defaultOpen={!entry}>
    {entry ? <p>{entry.legalIdentity}</p> : null}
    {institution ? <><p>{institution.description}</p><p>{fr ? "Type et service" : "Kind and service"} : {institution.kind} · {institution.service} · {STATUS[institution.assignment][lang]}</p></> : null}
    {actor ? <ActorCapabilities actor={actor} /> : null}
    {school ? <SchoolIdentity school={school} /> : null}
  </DrawerSection>;
}

function ActorCapabilities({ actor }: { actor: NonNullable<CanonicalPublicEntityProjection["publicActor"]> }) {
  return <>
    <p>{PARIS_ACTOR_CATEGORY_META[actor.category].label}</p>
    <p>{actor.roles.map((role) => PARIS_ACTOR_ROLE_LABELS[role]).join(" · ")}</p>
    <p>{actor.ecosystemRoles.map((role) => PARIS_ECOSYSTEM_ROLE_LABELS[role]).join(" · ")}</p>
    <ul className="list-disc pl-5">{actor.activities.map((activity, index) => <li key={index}>{activity}</li>)}</ul>
    {actor.platformStatus?.v2UnavailableFeaturesNote ? <p>{actor.platformStatus.v2UnavailableFeaturesNote}</p> : null}
  </>;
}

function SchoolIdentity({ school }: { school: NonNullable<NonNullable<CanonicalPublicEntityProjection["publicActor"]>["schoolProfile"]> }) {
  return <><p>UAI : {school.uai} · {school.level} · {school.sector}</p>
    <ul>{school.sources.map((source) => <li key={source.url}><PublicEvidenceLink url={source.url}>{source.label}</PublicEvidenceLink> · {school.verifiedAt}</li>)}</ul>
  </>;
}

function TerritoryDetails({ projection, fr }: { projection: CanonicalPublicEntityProjection; fr: boolean }) {
  const { publicActor: actor, directoryEntry: entry } = projection;
  const key = projection.identity.annuaireEntryId ?? projection.identity.networkActorId;
  const geo = key && Object.hasOwn(VERIFIED_PRINCIPAL_LOCATIONS, key) ? VERIFIED_PRINCIPAL_LOCATIONS[key] : null;
  const address = getNetworkPublicAddress(projection.identity.networkActorId ?? projection.identity.annuaireEntryId ?? null);
  const school = actor?.schoolProfile ?? (entry?.provenance === "editorial_seed" ? entry.schoolProfile : undefined);
  return <DrawerSection title={fr ? "Implantations et territoires" : "Sites and territories"}>
    <ResolvedSiteAddress geo={geo} address={address} fr={fr} />
    <SchoolAddressDetails school={school} fr={fr} />
    {projection.territories.length ? <p>{fr ? "Périmètre documenté" : "Documented scope"} : {projection.territories.join(", ")}</p> : null}
    <ActorTerritoryLabels actor={actor} fr={fr} />
    <p className="text-xs cmm-text-secondary">{fr ? "Une implantation ne prouve pas la desserte, l'accès au local ni l'autorisation de dépôt." : "A site does not establish coverage, access or drop-off permission."}</p>
  </DrawerSection>;
}

function ResolvedSiteAddress({ geo, address, fr }: {
  geo: (typeof VERIFIED_PRINCIPAL_LOCATIONS)[string] | null;
  address: ReturnType<typeof getNetworkPublicAddress>;
  fr: boolean;
}) {
  if (geo) return <p><PublicEvidenceLink url={geo.sourceUrl}>{geo.address}</PublicEvidenceLink> · {geo.nature} · {geo.verifiedAt}<span className="block text-xs cmm-text-secondary">{geo.lat.toFixed(6)}, {geo.lng.toFixed(6)}</span></p>;
  if (!address) return null;
  return <p><PublicEvidenceLink url={address.sourceUrl}>{address.label}</PublicEvidenceLink> · {address.nature} · {address.checkedAt} · {fr ? "Géocodage non établi" : "Geocode not established"}</p>;
}

function SchoolAddressDetails({ school, fr }: {
  school: NonNullable<CanonicalPublicEntityProjection["publicActor"]>["schoolProfile"] | undefined;
  fr: boolean;
}) {
  if (!school) return null;
  const distinctLabels = new Set(school.addresses.map((item) => item.label));
  return <><ul>{school.addresses.map((item) => <li key={item.sourceUrl + ":" + item.label}><PublicEvidenceLink url={item.sourceUrl}>{item.label}</PublicEvidenceLink></li>)}</ul>
    {distinctLabels.size > 1 ? <p>{fr ? "Adresses divergentes, à confirmer" : "Conflicting addresses, to confirm"}</p> : null}</>;
}

function ActorTerritoryLabels({ actor, fr }: { actor: CanonicalPublicEntityProjection["publicActor"]; fr: boolean }) {
  if (!actor) return null;
  return <>
    {actor.parisZone.scopeNote ? <p>{actor.parisZone.scopeNote}</p> : null}
    {actor.parisZone.arrondissements.length ? <p>{fr ? "Arrondissements" : "Districts"} : {actor.parisZone.arrondissements.join(", ")}</p> : null}
  </>;
}

function OrganizationDetails({ projection, fr, onOpen }: { projection: CanonicalPublicEntityProjection; fr: boolean; onOpen?: OpenPublicEntity }) {
  const { publicActor: actor, institution } = projection;
  if (!institution && !actor?.publicLeader && !projection.institutionalPeople.length) return null;
  const lang = fr ? 0 : 1;
  return <DrawerSection title={fr ? "Organisation et responsables" : "Organization and office holders"}>
    {institution?.legalEmployerId ? <p>{fr ? "Employeur juridique" : "Legal employer"} : <PublicEntityLink entity={{ institutionId: institution.legalEmployerId }} onOpen={onOpen}>{institutionName(institution.legalEmployerId)}</PublicEntityLink></p> : null}
    {institution?.unitId ? <p>{fr ? "Rattachement" : "Reporting unit"} : <PublicEntityLink entity={{ institutionId: institution.unitId }} onOpen={onOpen}>{institutionName(institution.unitId)}</PublicEntityLink></p> : null}
    {actor?.publicLeader ? <p><PublicEvidenceLink url={actor.publicLeader.sourceUrl}>{actor.publicLeader.name}</PublicEvidenceLink> · {actor.publicLeader.roleTitle} · {actor.publicLeader.verifiedAt}</p> : null}
    <ul>{projection.institutionalPeople.map(({ person, assignments }) => <li key={person.id}>
      <PublicEntityLink entity={{ institutionId: person.id }} onOpen={onOpen}>{person.name}</PublicEntityLink>
      <ul>{assignments.map(({ role, relation, status }) => <li key={relation.id}><PublicEntityLink entity={{ institutionId: role.id }} onOpen={onOpen}>{role.name}</PublicEntityLink> · {STATUS[status][lang]}</li>)}</ul>
    </li>)}</ul>
  </DrawerSection>;
}

function ContactDetails({ projection, fr }: { projection: CanonicalPublicEntityProjection; fr: boolean }) {
  const actor = projection.publicActor;
  const contacts = sanitizeAndDeduplicatePublicChannels(actor?.publicChannels ?? []);
  if (!actor && !projection.institutionalContact) return null;
  return <DrawerSection title={fr ? "Contacts et participation" : "Contacts and participation"}>
    {projection.institutionalContact ? <p><PublicEvidenceLink url={projection.institutionalContact.url}>{projection.institutionalContact.label}</PublicEvidenceLink> · {projection.institutionalContact.kind === "official_portal" ? (fr ? "Portail d’orientation" : "Guidance portal") : (fr ? "Contact fonctionnel" : "Functional contact")}</p> : null}
    {actor?.officialWebsite ? <p><PublicEvidenceLink url={actor.officialWebsite}>{fr ? "Site officiel" : "Official website"}</PublicEvidenceLink></p> : null}
    {actor?.publicContact ? <p><PublicEvidenceLink url={actor.publicContact.url}>{actor.publicContact.label}</PublicEvidenceLink>{actor.publicContact.email ? " · " + actor.publicContact.email : ""} · {actor.publicContact.certainty}</p> : null}
    <ul>{contacts.map((contact) => <li key={contact.url}><PublicEvidenceLink url={contact.url}>{contact.label}</PublicEvidenceLink> · <PublicEvidenceLink url={contact.provenance.sourceUrl}>{contact.provenance.sourceLabel}</PublicEvidenceLink> · {contact.provenance.verifiedAt} · {contact.provenance.certainty}</li>)}</ul>
    {actor?.participationModalities.length ? <p>{fr ? "Publics concernés" : "Participation"} : {actor.participationModalities.map((mode) => PARTICIPATION_MODALITY_LABELS[mode]).join(" · ")}</p> : null}
  </DrawerSection>;
}

function EquipmentDetails({ projection, fr }: { projection: CanonicalPublicEntityProjection; fr: boolean }) {
  const actor = projection.publicActor;
  if (!actor) return null;
  return <DrawerSection title={fr ? "Services et moyens" : "Services and equipment"}>
    <p>{EQUIPMENT_STATUS_LABELS[actor.equipmentAvailability.status]} · {actor.equipmentAvailability.certainty}</p>
    <p>{actor.equipmentAvailability.summary}</p>
    {actor.equipmentAvailability.items?.length ? <ul className="list-disc pl-5">{actor.equipmentAvailability.items.map((item) => <li key={item}>{item}</li>)}</ul> : null}
    <PublicEvidenceLink url={actor.equipmentAvailability.sourceUrl}>{fr ? "Source du matériel" : "Equipment source"}</PublicEvidenceLink>
  </DrawerSection>;
}

function OperationsAndFunding({ projection, fr }: { projection: CanonicalPublicEntityProjection; fr: boolean }) {
  const { publicActor: actor } = projection;
  return <>
    {projection.scheduledOperations.length ? <DrawerSection title={fr ? "Opérations programmées" : "Scheduled operations"}>{projection.scheduledOperations.map((operation) => <details key={operation.id}><summary>{operation.label} · {operation.date}</summary><ScheduledOperationDetails operation={operation} fr={fr} /></details>)}</DrawerSection> : null}
    {actor?.funding?.sources.length ? <FundingDetails actor={actor} fr={fr} /> : null}
  </>;
}

function FundingDetails({ actor, fr }: { actor: NonNullable<CanonicalPublicEntityProjection["publicActor"]>; fr: boolean }) {
  const funding = actor.funding;
  if (!funding) return null;
  return <DrawerSection title={fr ? "Financement" : "Funding"}>
    <p>{funding.entityName} · {funding.period ?? (fr ? "Période non établie" : "Period not established")}</p>
    {funding.calculationBase ? <p>{funding.calculationBase}</p> : null}
    <ul>{funding.sources.map((source, index) => <li key={index}>{source.label}{source.sharePercent != null ? " · " + source.sharePercent + " %" : ""}{source.amountEur != null ? " · " + source.amountEur.toLocaleString(fr ? "fr-FR" : "en-GB") + " €" : ""}</li>)}</ul>
    {!funding.sharesPublished ? <p>{fr ? "Parts non publiées" : "Shares not published"}</p> : null}
    {funding.notes ? <p>{funding.notes}</p> : null}
    <PublicEvidenceLink url={funding.sourceUrl}>{fr ? "Source consultée le" : "Source checked on"} {funding.verifiedAt}</PublicEvidenceLink>
  </DrawerSection>;
}

function SourcesAndEvidence({ projection, fr }: { projection: CanonicalPublicEntityProjection; fr: boolean }) {
  const actor = projection.publicActor;
  return <DrawerSection title={fr ? "Sources et preuve" : "Sources and evidence"}>
    {actor ? <p><PublicEvidenceLink url={actor.provenance.sourceUrl}>{actor.provenance.sourceLabel}</PublicEvidenceLink> · {actor.verifiedAt} · {actor.provenance.certainty}{actor.provenance.secondarySourceUrl ? <><span> · </span><PublicEvidenceLink url={actor.provenance.secondarySourceUrl}>{fr ? "Source secondaire" : "Secondary source"}</PublicEvidenceLink></> : null}</p> : null}
    <ul>{projection.institutionSources.map((source) => <li key={source.id}><PublicEvidenceLink url={source.url}>{source.label}</PublicEvidenceLink> · {source.evidence} · {source.verifiedAt}{source.sourceContentDate ? " · " + source.sourceContentDate : ""}</li>)}</ul>
    <ul>{projection.sources.map((source) => <li key={source.url + ":" + source.label}><PublicEvidenceLink url={source.url}>{source.label}</PublicEvidenceLink> · {source.evidence} · {source.verifiedAt}</li>)}</ul>
  </DrawerSection>;
}
