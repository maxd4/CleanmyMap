export type ExplorerCartographyEntry = {
  pageId: string;
  title: string;
  route: string;
  relations: Array<{ targetPageId: string; type: string }>;
};

export function ExplorerCartographyEmpty({ locale }: { locale: "fr" | "en" }) {
  return (
    <section
      aria-labelledby="explorer-cartography-title"
      className="mx-auto w-full max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-sm sm:p-10 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
      tabIndex={0}
    >
      <h2 id="explorer-cartography-title" className="text-2xl font-bold">
        {locale === "fr" ? "Cartographie du site" : "Site map"}
      </h2>
      <p className="mt-3 max-w-prose leading-relaxed text-slate-700 dark:text-slate-300">
        {locale === "fr"
          ? "La cartographie sera affichée lorsque des pages auront été approuvées pour publication."
          : "The map will appear when pages have been approved for publication."}
      </p>
    </section>
  );
}

export function ExplorerCartographyView({ locale, entries }: { locale: "fr" | "en"; entries: ExplorerCartographyEntry[] }) {
  const safeEntries = entries.filter((entry) =>
    typeof entry?.route === "string" && entry.route.startsWith("/") &&
    !entry.route.startsWith("//") && !entry.route.includes("\\") && !/\s/u.test(entry.route),
  );
  if (safeEntries.length === 0) return <ExplorerCartographyEmpty locale={locale} />;
  return (
    <section aria-labelledby="explorer-cartography-title" className="mx-auto w-full max-w-4xl">
      <h2 id="explorer-cartography-title" className="text-2xl font-bold text-slate-950 dark:text-slate-100">
        {locale === "fr" ? "Cartographie du site" : "Site map"}
      </h2>
      <ul className="mt-5 grid gap-4 sm:grid-cols-2">
        {safeEntries.map((entry) => (
          <li key={entry.pageId} className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
            <a className="font-semibold text-blue-800 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4 dark:text-blue-300" href={entry.route}>
              {entry.title}
            </a>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{entry.route}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
