import { TRAINING_IMPACT_EVIDENCE } from "@/lib/environmental-impact-estimator/training-impact";
import { allocateTrainingEnergy, amortizationTasks } from "@/lib/environmental-impact-estimator/training-impact";

const dimensions = [
  ["Annotation et modération", "Conditions de travail et exposition varient selon le contrat et le pays; aucune quantité universelle par token.", "https://www.ilo.org/publications/flagship-reports/role-digital-labour-platforms-transforming-world-work"],
  ["Captation des gestes et robotisation", "Des enquêtes décrivent des tâches filmées; elles ne prouvent pas une pratique universelle ni un remplacement généralisé.", "https://www.theguardian.com/global-development/2026/jun/24/indian-factory-workers-told-film-themselves-for-ai-robots"],
  ["Emploi et compétences", "L'exposition d'une tâche ne signifie pas la suppression d'un emploi; les effets dépendent du contexte.", "https://www.ilo.org/publications/generative-ai-and-jobs-refined-global-index-occupational-exposure"],
  ["Artistes et droits", "Autorisations, rémunération et imitation se discutent selon les œuvres, les secteurs et les juridictions.", "https://copyright.gov/policy/artificial-intelligence/"],
  ["Géopolitique", "Concentration des capacités et dépendances stratégiques sont des enjeux, sans causalité de conflit déduite.", "https://www.iea.org/reports/energy-and-ai"],
  ["Gouvernance et droits", "Transparence, recours, surveillance et concentration demandent une évaluation par cas.", "https://digitallibrary.un.org/record/4062495?ln=en"],
  ["Sols et territoires", "Emprise, bruit, eau et biodiversité sont des pressions locales mesurables par site, pas par token.", "https://www.iea.org/reports/powering-artificial-intelligence/executive-summary"],
  ["Matériaux et déchets électroniques", "Fabrication et fin de vie des équipements relèvent d'une ACV distincte de l'énergie opérationnelle.", "https://www.itu.int/en/ITU-D/Environment/Pages/Publications/The-Global-E-waste-Monitor-2024.aspx"],
  ["Cognition, éducation et information", "Apprentissage, erreurs, biais et inclusion varient selon l'usage et le protocole étudiés.", "https://www.unesco.org/en/articles/guidance-generative-ai-education-and-research"],
] as const;

export function TrainingImpactEducation({ locale = "fr" }: { locale?: "fr" | "en" }) {
  const fr = locale === "fr";
  const allocation = allocateTrainingEnergy(1200, 1000, 100, 0.03);
  const paybackTasks = amortizationTasks(100, 0.5, 0.25, true, true);
  return <section aria-labelledby="training-impact-title" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
    <h2 id="training-impact-title" className="text-xl font-bold">{fr ? "Comprendre les modèles : au-delà de l'empreinte environnementale mesurable" : "Understanding models: beyond measurable environmental footprints"}</h2>
    <p className="mt-2 text-sm text-slate-700">{fr ? "Ces preuves publiques décrivent des phases et frontières précises. Elles sont pédagogiques et ne s'ajoutent pas à votre bilan, à votre défi ou à vos XP." : "These public records describe specific phases and boundaries. They are educational and are not added to your personal balance, challenge, or XP."}</p>
    <h3 className="mt-5 font-semibold">{fr ? "Entraînement et inférence : preuves qualifiées" : "Training and inference: qualified evidence"}</h3>
    <div className="mt-3 grid gap-3 md:grid-cols-2">
      {TRAINING_IMPACT_EVIDENCE.map((item) => <article key={`${item.modelId}:${item.modelVersion}:${item.phase}`} className="rounded-xl border p-4">
        <h4 className="font-semibold">{item.modelVersion} · {item.phase === "pretraining" ? "pré-entraînement" : item.phase === "post_training" ? "post-entraînement" : "inférence"}</h4>
        <p className="mt-1 text-sm">{item.modelId} · {item.energyKwh === null ? "Énergie : NA" : `Énergie : ${item.energyKwh.toLocaleString("fr-FR")} kWh`} · frontière : {item.boundary} · statut : {item.proofStatus} · source datée : {item.publishedOn}</p>
        <p className="mt-1 text-sm text-slate-700">{item.notes}</p>
        <a className="mt-2 inline-block text-sm font-medium underline" href={item.sourceUrl} target="_blank" rel="noreferrer">{fr ? "Consulter la source" : "Read the source"}</a>
      </article>)}
    </div>
    <p className="mt-4 text-sm">{fr ? "Comparaison énergie ÷ énergie uniquement si modèle, version et frontière concordent. Les ratios de tokens ne sont jamais des ratios de pollution. Allocation et amortissement restent des scénarios hypothétiques; aucune dilution comptable n'efface l'énergie historique." : "Energy-to-energy comparison only when model, version, and boundary match. Token ratios are never pollution ratios. Allocation and amortization remain hypothetical; accounting allocation does not erase historical energy."}</p>
    <aside className="mt-4 rounded-xl bg-indigo-50 p-4" aria-label={fr ? "Exemples hypothétiques" : "Hypothetical examples"}>
      <h3 className="font-semibold">{fr ? "Simulations fictives, hors bilan personnel" : "Fictional simulations, outside the personal balance"}</h3>
      <p className="mt-2 text-sm">{fr ? `Avec 1 200 kWh fictifs, 1 000 personnes et 100 jours : ${allocation?.perPersonDayKwh} kWh/personne/jour alloués; l'énergie historique reste 1 200 kWh. À 0,030 kWh/personne/jour, équivalence arithmétique : ${allocation?.fleetPaybackDays} jours pour la flotte et ${allocation?.personalPaybackDays} jours pour une personne seule.` : `With fictional 1,200 kWh, 1,000 people, and 100 days: ${allocation?.perPersonDayKwh} kWh/person/day allocated; historical energy remains 1,200 kWh. At 0.030 kWh/person/day, arithmetic equivalence is ${allocation?.fleetPaybackDays} fleet days or ${allocation?.personalPaybackDays} days for one person.`}</p>
      <p className="mt-2 text-sm">{fr ? `Exemple d'amortissement hypothétique : 100 kWh de développement, économie comparable de 0,25 kWh/tâche, qualité acceptable → ${paybackTasks} tâches. Une économie nulle ou négative donne NA.` : `Hypothetical amortization: 100 kWh development, comparable savings of 0.25 kWh/task, acceptable quality → ${paybackTasks} tasks. Zero or negative savings gives NA.`}</p>
    </aside>
    <h3 className="mt-5 font-semibold">{fr ? "Au-delà des indicateurs environnementaux" : "Beyond environmental indicators"}</h3>
    <p className="mt-1 text-sm text-slate-700">{fr ? "Un risque ou une exposition ne prouve pas qu'un dommage s'est réalisé. Ces dimensions restent distinctes et ne sont ni notées ni attribuées à votre usage individuel." : "Risk or exposure does not prove that harm occurred. These dimensions remain separate, unscored, and unattributed to your individual use."}</p>
    <ul className="mt-3 grid gap-3 md:grid-cols-2">
      {dimensions.map(([title, detail, sourceUrl]) => <li key={title} className="rounded-lg bg-slate-50 p-3"><strong>{title}.</strong> {detail} <a className="underline" href={sourceUrl} target="_blank" rel="noreferrer">{fr ? "Source documentée (date et limites)" : "Documented source (date and limitations)"}</a></li>)}
    </ul>
    <nav aria-label={fr ? "Pour approfondir" : "Learn more"} className="mt-5 flex flex-wrap gap-4 text-sm font-semibold">
      <a className="underline" href="/methodologie">{fr ? "Méthodologie" : "Methodology"}</a>
      <a className="underline" href="/learn/comprendre">{fr ? "Apprendre" : "Learn"}</a>
    </nav>
  </section>;
}
