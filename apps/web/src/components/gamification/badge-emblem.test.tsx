import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BadgeEmblem, formatBadgeRank } from "./badge-emblem";
const render=(missionId:string,rank:number,acquired=true)=>renderToStaticMarkup(createElement(BadgeEmblem,{missionId,rank,acquired,label:"Mission grade "+rank}));
describe("BadgeEmblem",()=>{
  it("uses a stable mission icon and different frames for Mohs and a role",()=>{
    const impact=render("mohs_butts",3);
    const role=render("terrain_specialization:cigarette_butts",3);
    expect(impact).toContain('data-badge-scale="mohs"');
    expect(role).toContain('data-badge-scale="participant"');
    expect(impact).toContain('data-badge-material="calcite"');
    expect(role).toContain('data-badge-material="silver"');
    expect(impact).toContain('aria-label="Mission grade 3"');
  });
  it("preserves the mission even for a locked grade",()=>{
    const markup=render("organisation",5,false);
    expect(markup).toContain('data-badge-material="locked"');
    expect(markup).toContain('data-badge-mission="organisation"');
    expect(markup).not.toContain('data-badge-material="emerald"');
  });
  it("uses the supplied double-contour emblem with a central glyph and roman cartouche",()=>{
    const markup=render("organisation",4);
    expect(markup).toContain('data-badge-scale="gem"');
    expect(markup).toContain('data-badge-rank="4"');
    expect(markup).toContain('data-badge-grade-cartouche');
    expect(markup).toContain(">IV</span>");
    expect(markup).toContain('stroke-opacity=".6"');
    expect(markup).toContain('exhaustive-only');
    expect(markup).toContain('text-[#be123c]');
  });
  it("uses roman numerals for the first twenty grades and compact decimal thereafter",()=>{
    expect(formatBadgeRank(1)).toBe("I");
    expect(formatBadgeRank(4)).toBe("IV");
    expect(formatBadgeRank(9)).toBe("IX");
    expect(formatBadgeRank(20)).toBe("XX");
    expect(formatBadgeRank(21)).toBe("21");
    expect(formatBadgeRank(1000)).toBe("1000");
  });
  it("renders the rounded amber mission tile without a grade claim",()=>{
    const markup=renderToStaticMarkup(createElement(BadgeEmblem,{missionId:"participation",label:"Participation",acquired:false,variant:"mission"}));
    expect(markup).toContain('data-badge-variant="mission"');
    expect(markup).toContain('text-[#d97706]');
    expect(markup).not.toContain('data-badge-grade-cartouche');
    expect(markup).not.toContain('data-badge-material');
  });
});
