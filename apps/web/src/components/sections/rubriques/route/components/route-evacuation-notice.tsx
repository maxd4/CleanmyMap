import type { RouteEvacuationResolution } from "@/lib/route/route-evacuation-reference";

export function RouteEvacuationNotice({
  resolution,
  fr,
  compact = false,
}: {
  resolution: RouteEvacuationResolution;
  fr: boolean;
  compact?: boolean;
}) {
  const isAvailable = resolution.status === "available";
  return (
    <section
      aria-label={fr ? "Repère logistique de fin de parcours" : "End-of-route logistics reference"}
      data-route-evacuation-status={resolution.status}
      className={compact
        ? "rounded-xl border border-sky-200/20 bg-slate-950/85 px-3 py-2 text-xs text-slate-100 backdrop-blur-xl"
        : "rounded-2xl border border-sky-200/20 bg-sky-950/35 px-4 py-3 text-sm text-sky-50"}
    >
      <p className="font-bold">{fr ? "Repère logistique proche de l’arrivée" : "Logistics reference near arrival"}</p>
      {isAvailable ? (
        <ul className="mt-2 space-y-2">
          {resolution.references.map((reference) => (
            <li key={reference.id}>
              <span className="font-semibold">{reference.label}</span>
              <span className="text-sky-100/75"> · {Math.round(reference.distanceMeters)} m · {reference.provenance.label}</span>
              <span className="block text-xs text-sky-100/70">{fr ? "Source mise à jour le" : "Source updated"} {reference.provenance.updatedAt}</span>
              <a className="mt-1 inline-block text-xs font-semibold underline" href={reference.provenance.url} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">
                {fr ? "Consulter la source" : "View source"}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-sky-100/75">
          {resolution.reason === "source-unavailable"
            ? fr
              ? "Aucun point versionné et autorisé pour les sacs collectés n’est disponible. Confirmez l’exutoire avant le départ."
              : "No versioned, authorized drop-off reference for collected bags is available. Confirm the destination before departure."
            : resolution.reason === "no-nearby-references"
              ? fr
                ? `Aucun repère autorisé dans un rayon de ${resolution.radiusMeters} m.`
                : `No authorized reference within ${resolution.radiusMeters} m.`
              : fr
                ? "Point d’arrivée indisponible : aucun repère n’a été résolu."
                : "Arrival point unavailable: no reference was resolved."}
        </p>
      )}
      <p className="mt-1 text-[0.7rem] text-sky-100/65">
        {fr ? "Information hors tracé, sans détour ajouté." : "Informational only, outside the route with no detour added."}
      </p>
    </section>
  );
}
