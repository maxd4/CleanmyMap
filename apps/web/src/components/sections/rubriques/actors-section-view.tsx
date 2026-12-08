"use client";

import { AnimatePresence, motion } from "framer-motion";
import { MapPin, Target, TrendingUp, Users } from "lucide-react";

import { CmmSkeleton } from "@/components/ui/cmm-skeleton";
import { RubriqueCard } from "@/components/ui/rubrique-card";
import { buildActorActivityCards } from "@/lib/community/engagement";

type ActorActivityCard = ReturnType<typeof buildActorActivityCards>[number];

export function ActorsHotspotsCard({
  fr,
  loading,
  complete,
  hotspots,
}: {
  fr: boolean;
  loading: boolean;
  complete: boolean;
  hotspots: Array<[string, number]>;
}) {
  return (
    <RubriqueCard
      initial={{ opacity: 1, x: -20 }}
      whileInView={{ opacity: 1, x: 0 }}
      themeColor="indigo"
      surfaceKind="neutral"
      watermarkIcon={TrendingUp}
      watermarkSize={160}
    >
      <div className="mb-6 flex items-center gap-4">
        <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-3 text-indigo-700 dark:border-indigo-500/20 dark:bg-indigo-500/10 dark:text-indigo-300">
          <Target size={20} />
        </div>
        <h3 className="text-xl font-black tracking-tight text-slate-900 dark:text-slate-50">
          {fr ? "Actions (12 mois)" : "Actions (12 months)"}
        </h3>
      </div>
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 6 }, (_, i) => (
            <CmmSkeleton
              key={i}
              variant="rectangular"
              className="h-14 rounded-2xl bg-slate-100 dark:bg-slate-800"
            />
          ))}
        </div>
      ) : (
        <ul className="space-y-3">
          {hotspots.map(([area, count], index) => (
            <motion.li
              key={area}
              initial={{ opacity: 1, y: 10 }}
              whileInView={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.05 }}
              className="group flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-5 py-4 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
            >
              <div className="flex items-center gap-4">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-indigo-200 bg-indigo-100 text-xs font-black text-indigo-800 transition-transform group-hover:scale-110 dark:border-indigo-500/30 dark:bg-slate-950 dark:text-indigo-300">
                  {index + 1}
                </span>
                <span className="text-sm font-black tracking-tight text-slate-900 dark:text-slate-50">
                  {area}
                </span>
              </div>
              <div className="text-right">
                <p className="text-lg font-black tracking-tight text-slate-900 dark:text-slate-50">
                  {count}
                </p>
                <p className="text-xs font-black uppercase tracking-widest text-slate-600 dark:text-slate-300">
                  Actions
                </p>
              </div>
            </motion.li>
          ))}
          {hotspots.length === 0 && (
            <li className="space-y-4 p-10 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                <MapPin size={24} />
              </div>
              <p className="text-xs font-bold italic text-slate-600 dark:text-slate-300">
                {complete
                  ? fr ? "Aucune action sur cette période." : "No action for this period."
                  : fr ? "Aucune action exploitable dans cet échantillon incomplet." : "No usable actions in this incomplete sample."}
              </p>
            </li>
          )}
        </ul>
      )}
    </RubriqueCard>
  );
}

export function ActorsActivityGrid({
  fr,
  loading,
  complete,
  cards,
}: {
  fr: boolean;
  loading: boolean;
  complete: boolean;
  cards: ActorActivityCard[];
}) {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="rounded-2xl border border-indigo-200 bg-indigo-50 p-3 text-indigo-700 dark:border-indigo-500/20 dark:bg-indigo-500/10 dark:text-indigo-300">
            <Users size={20} />
          </div>
          <h3 className="text-xl font-black tracking-tight text-slate-900 dark:text-slate-50">
            {fr ? "Acteurs observés dans les actions" : "Actors observed in actions"}
          </h3>
        </div>
        <div className="rounded-full border border-slate-200 bg-slate-100 px-4 py-2 text-xs font-black uppercase tracking-widest text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
          {cards.length} {fr ? "Observés" : "Observed"}
        </div>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        {loading ? (
          Array.from({ length: 4 }, (_, i) => (
            <CmmSkeleton
              key={i}
              variant="rectangular"
              className="h-64 rounded-[2.5rem] bg-slate-100 dark:bg-slate-800"
            />
          ))
        ) : (
          <AnimatePresence mode="popLayout">
            {cards.map((card, idx) => (
              <RubriqueCard
                key={card.actor}
                initial={{ opacity: 1, scale: 0.95 }}
                whileInView={{ opacity: 1, scale: 1 }}
                transition={{ delay: idx * 0.05 }}
                themeColor="indigo"
                surfaceKind="neutral"
                withTopBar={false}
                className="flex flex-col justify-between"
              >
                <div className="space-y-6">
                  <h3 className="text-xl font-black leading-tight tracking-tight text-slate-900 transition-colors group-hover:text-indigo-700 dark:text-slate-50 dark:group-hover:text-indigo-300">
                    {card.actor}
                  </h3>
                  <div className="grid grid-cols-2 gap-4">
                    {[
                      { label: "Zone", value: card.zone },
                      { label: "Actions", value: card.actions },
                      {
                        label: fr ? "Qualité des actions" : "Action quality",
                        value: card.avgActionQuality === null ? (fr ? "Indisponible" : "Unavailable") : `${card.avgActionQuality}%`,
                      },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-900"
                      >
                        <p className="mb-1 text-xs font-black uppercase tracking-widest text-slate-600 dark:text-slate-300">
                          {stat.label}
                        </p>
                        <p className="text-sm font-black text-slate-900 dark:text-slate-50">
                          {stat.value}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </RubriqueCard>
            ))}
          </AnimatePresence>
        )}
        {!loading && cards.length === 0 && (
          <div className="col-span-full flex flex-col items-center justify-center space-y-4 rounded-[2.5rem] border border-dashed border-slate-300 bg-slate-50 py-20 text-center dark:border-slate-700 dark:bg-slate-900">
            <div className="rounded-full bg-slate-200 p-6 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <Users size={48} />
            </div>
            <p className="max-w-xs text-sm font-bold text-slate-700 dark:text-slate-300">
              {complete
                ? fr
                  ? "Aucun acteur nommé n'est encore présent dans les actions récentes."
                  : "No named actor is present in recent actions yet."
                : fr
                  ? "Aucun acteur exploitable dans cet échantillon incomplet."
                  : "No usable actor in this incomplete sample."}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
