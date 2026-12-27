import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SpogomiCachanBalance, SpogomiCachanOverview, SpogomiCachanRankings, SpogomiCachanTeams } from "./spogomi-cachan-closure-summary";
import { getSpogomiCachanDemoClosureProjection } from "@/lib/spogomi/cachan-closure";

describe("Spogomi Cachan closure rankings", () => {
  it("renders the direct ratio unit separately from the counted total", () => {
    const projection = getSpogomiCachanDemoClosureProjection();
    const markup = renderToStaticMarkup(<SpogomiCachanRankings projection={projection} />);

    expect(markup).toContain("mégots/participant");
    expect(markup).toContain("mégots comptés directement");
    expect(markup).not.toContain("mégots ·");
  });

  it("renders the read-only synthetic overview, team cards and division-filtered projections", () => {
    const projection = getSpogomiCachanDemoClosureProjection();
    const teams = projection.divisions.map((division) => ({
      team_ref: division.teams[0]!.teamRef,
      division_ref: division.divisionRef,
      place_ids: division.teams[0]!.placeIds,
    }));
    const overview = renderToStaticMarkup(<SpogomiCachanOverview projection={projection} />);
    const teamCards = renderToStaticMarkup(<SpogomiCachanTeams projection={projection} teams={teams} />);
    const worldCup = renderToStaticMarkup(<SpogomiCachanRankings projection={projection} divisionFilter="world_cup" />);
    const casualBalance = renderToStaticMarkup(<SpogomiCachanBalance projection={projection} divisionFilter="casual" />);
    const allBalance = renderToStaticMarkup(<SpogomiCachanBalance projection={projection} />);

    expect(overview).toContain("Simulation clôturée · lecture seule");
    expect(overview).toContain(projection.syntheticNotice);
    expect(teamCards).toContain("aucune donnée nominative n’est exposée");
    expect(teamCards).toContain("World Cup");
    expect(worldCup).toContain("World Cup");
    expect(worldCup).not.toContain("Casual");
    expect(casualBalance).toContain("Bilan environnemental synthétique");
    expect(allBalance).toContain("Masse de mégots");
  });
});
