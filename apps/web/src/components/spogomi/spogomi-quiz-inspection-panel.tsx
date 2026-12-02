import type { SpogomiQuizInspectionDivision } from "@/lib/spogomi/quiz-inspection-service";
import { CmmCard } from "@/components/ui/cmm-card";

type Props = { eventSlug: string; divisions: readonly SpogomiQuizInspectionDivision[] };

export function SpogomiQuizInspectionPanel({ eventSlug, divisions }: Props) {
  const settingsHref = `/spogomi/${encodeURIComponent(eventSlug)}/espace#settings`;
  return <div className="space-y-5" data-testid="spogomi-quiz-inspection">
    <div><h2 className="text-xl font-black text-slate-950">Quiz réglementaires de l’événement</h2><p className="cmm-text-body mt-1">Aperçu en lecture seule des contrats participant et arbitre. Les bonnes réponses et les clés de correction ne sont pas incluses.</p></div>
    <a className="inline-flex min-h-11 items-center font-bold text-emerald-900 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700" href={`/spogomi/reglements-documents#participants`}>Règlements et documents</a>
    {!divisions.length ? <p role="status" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">Aucune division réglementaire n’est disponible pour cet événement. Vérifiez ses paramètres.</p> : null}
    <div className="space-y-6">{divisions.map((division) => <section key={division.id} aria-labelledby={`quiz-division-${division.id}`} className="space-y-3">
      <h3 id={`quiz-division-${division.id}`} className="text-lg font-black text-emerald-950">{division.type === "world_cup" ? "World Cup" : "Casual"}</h3>
      <div className="grid gap-4 xl:grid-cols-2">
        <QuizCard kind="participant" definition={division.participantQuiz} settingsHref={settingsHref} />
        <QuizCard kind="referee" definition={division.refereeQuiz} settingsHref={settingsHref} />
      </div>
    </section>)}</div>
  </div>;
}

function QuizCard({ kind, definition, settingsHref }: {
  kind: "participant" | "referee";
  definition: SpogomiQuizInspectionDivision["participantQuiz"] | SpogomiQuizInspectionDivision["refereeQuiz"];
  settingsHref: string;
}) {
  const title = kind === "participant" ? "Quiz participant" : "Quiz arbitre";
  const criteria = kind === "participant"
    ? "Réussite : toutes les questions critiques doivent être justes et au moins 80 % des autres. Toutes les questions sont obligatoires ; le contrat ne fixe pas de limite de tentatives."
    : "Réussite : toutes les questions critiques doivent être justes et au moins 90 % des autres. Limite actuelle : 10 tentatives par heure.";
  const available = definition?.available === true;
  const status = definition === null ? "Données indisponibles" : available ? "Disponible" : "Indisponible · informations à compléter ou vérifier";
  const version = definition?.regulationVersion ?? "Non disponible";
  const source = definition?.sourceReference ?? "Non renseignée";
  const quizVersion = definition?.quizVersion ?? "Non disponible";
  const questionCount = available ? String(definition.questions.length) : "Non disponible";
  const missing = definition && !definition.available ? definition.missing : [];

  return <CmmCard as="article" tone={available ? "emerald" : "amber"} variant="glass" className="space-y-4 p-5" data-testid={`spogomi-${kind}-quiz-card`}>
    <div className="flex items-start justify-between gap-3"><h4 className="text-lg font-black text-slate-950">{title}</h4><span className={`rounded-full px-3 py-1 text-xs font-black ${available ? "bg-emerald-100 text-emerald-950" : "bg-amber-100 text-amber-950"}`}>{status}</span></div>
    <dl className="grid gap-2 text-sm sm:grid-cols-2"><div><dt className="font-bold">Version réglementaire</dt><dd className="break-all">{version}</dd></div><div><dt className="font-bold">Source réglementaire</dt><dd className="break-all">{source}</dd></div><div><dt className="font-bold">Version du quiz</dt><dd className="break-all">{quizVersion}</dd></div><div><dt className="font-bold">Nombre de questions</dt><dd>{questionCount}</dd></div></dl>
    <p className="text-sm leading-6 text-slate-800">{criteria}</p>
    {missing.length ? <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3"><h5 className="font-bold text-amber-950">Éléments manquants ou non vérifiés</h5><ul className="list-disc space-y-1 pl-5 text-sm text-amber-950">{missing.map((item) => <li key={item.id}>{item.label} · {item.status === "not_verified" ? "à vérifier" : "à compléter"}{item.detail ? ` — ${item.detail}` : ""}</li>)}</ul><a href={settingsHref} className="inline-flex min-h-11 items-center font-bold text-amber-950 underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700">Ouvrir les paramètres de l’événement</a></div> : null}
    {definition && !definition.available && missing.length === 0 ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><p>L’organisation n’a pas encore fourni le détail des éléments manquants ou à vérifier.</p><a href={settingsHref} className="mt-2 inline-flex min-h-11 items-center font-bold underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700">Vérifier les paramètres</a></div> : null}
    {definition === null ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><p>Le contrat du quiz n’a pas pu être chargé. Aucun contenu n’est présenté comme vérifié.</p><a href={settingsHref} className="mt-2 inline-flex min-h-11 items-center font-bold underline underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700">Vérifier les paramètres</a></div> : null}
    {available ? <ol className="space-y-3">{definition.questions.map((question, index) => <li key={question.id} className="rounded-xl border border-slate-200 bg-white/80 p-4"><h5 className="font-bold text-slate-950">{index + 1}. {question.prompt}{question.critical ? <span className="ml-2 inline-flex rounded-full bg-rose-100 px-2 py-0.5 text-xs font-black text-rose-900">Critique</span> : null}</h5><ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-800">{question.options.map((option) => <li key={option.id}>{option.label}</li>)}</ul></li>)}</ol> : null}
  </CmmCard>;
}
